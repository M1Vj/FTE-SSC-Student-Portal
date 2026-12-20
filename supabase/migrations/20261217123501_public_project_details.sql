-- Rollout phase 1 (expand): create the service-role-only project projection RPC
-- without altering existing public table grants so the prior release keeps
-- operating while the server-masked release rolls out and is verified.
-- Rollout phase 2 (contract) restricts financial columns on public tables.
begin;

-- The owner can read raw details, so enforce the project, term, visibility,
-- section-flag, and expense publication boundaries before returning any data.
create function public.public_project_details(p_term_key text)
returns table (
  id text,
  council_id text,
  slug text,
  name text,
  status text,
  summary text,
  details jsonb,
  details_public boolean,
  card_meta_public boolean,
  card_budget_spent_cents bigint
)
language sql stable security definer set search_path = '' as $$
  select project.id, project.council_id, project.slug, project.name, project.status,
    project.summary,
    case
      when not vis.details_valid then null::jsonb
      else
        (case when project.details ? 'sdgs'
          then jsonb_build_object('sdgs', project.details -> 'sdgs')
          else '{}'::jsonb end)
        || (case when vis.card_meta_visible then
          (case when project.details ? 'owner'
            then jsonb_build_object('owner', project.details -> 'owner')
            else '{}'::jsonb end)
          || (case when project.details ? 'timeline'
            then jsonb_build_object('timeline', project.details -> 'timeline')
            else '{}'::jsonb end)
          else '{}'::jsonb end)
        || (case when vis.page_public then
          jsonb_build_object(
            'linkedReceipts', coalesce(spend.receipts, '[]'::jsonb),
            'budgetSpentCents', coalesce(spend.total, 0)
          )
          || (case when project.details ? 'budgetPlannedCents'
            then jsonb_build_object('budgetPlannedCents', project.details -> 'budgetPlannedCents')
            else '{}'::jsonb end)
          || (case when vis.show_overview and project.details ? 'description'
            then jsonb_build_object('description', project.details -> 'description')
            else '{}'::jsonb end)
          || (case when vis.show_overview and project.details ? 'objectives'
            then jsonb_build_object('objectives', project.details -> 'objectives')
            else '{}'::jsonb end)
          || (case when vis.show_results and project.details ? 'currentStatus'
            then jsonb_build_object('currentStatus', project.details -> 'currentStatus')
            else '{}'::jsonb end)
          || (case when vis.show_results and project.details ? 'accomplishment'
            then jsonb_build_object('accomplishment', nested.accomplishment)
            else '{}'::jsonb end)
          || (case when vis.show_evidence and project.details ? 'photos'
            then jsonb_build_object('photos', project.details -> 'photos')
            else '{}'::jsonb end)
          || (case when vis.show_documents and project.details ? 'documents'
            then jsonb_build_object('documents', nested.documents)
            else '{}'::jsonb end)
          || (case when not (
              vis.show_overview and vis.show_results and vis.show_evidence and vis.show_documents
            )
            then jsonb_build_object(
              'publicSections', jsonb_build_object(
                'overview', vis.show_overview,
                'results', vis.show_results,
                'evidence', vis.show_evidence,
                'documents', vis.show_documents
              )
            )
            else '{}'::jsonb end)
          else '{}'::jsonb end)
    end,
    project.details_public, project.card_meta_public,
    case
      when vis.details_valid and not vis.page_public and vis.card_meta_visible
        then coalesce(spend.total, 0)::bigint
      else null::bigint
    end
  from public.projects project
  join public.academic_terms term on term.id = project.term_id
    and term.council_id = project.council_id
    and term.publication_status = 'published'
  cross join lateral (
    select
      coalesce(project.details_public, project.status = 'Completed') as page_public,
      coalesce(project.details_public, project.status = 'Completed')
        or coalesce(project.card_meta_public, true) as card_meta_visible,
      coalesce(
        jsonb_typeof(project.details) = 'object'
        and (
          not (project.details ? 'publicSections')
          or (
            jsonb_typeof(project.details -> 'publicSections') = 'object'
            and coalesce(jsonb_typeof(project.details #> '{publicSections,overview}') = 'boolean', false)
            and coalesce(jsonb_typeof(project.details #> '{publicSections,results}') = 'boolean', false)
            and coalesce(jsonb_typeof(project.details #> '{publicSections,evidence}') = 'boolean', false)
            and coalesce(jsonb_typeof(project.details #> '{publicSections,documents}') = 'boolean', false)
          )
        ),
        false
      ) as details_valid,
      case
        when jsonb_typeof(project.details) = 'object' and not (project.details ? 'publicSections')
          then true
        else coalesce(project.details #> '{publicSections,overview}' = 'true'::jsonb, false)
      end as show_overview,
      case
        when jsonb_typeof(project.details) = 'object' and not (project.details ? 'publicSections')
          then true
        else coalesce(project.details #> '{publicSections,results}' = 'true'::jsonb, false)
      end as show_results,
      case
        when jsonb_typeof(project.details) = 'object' and not (project.details ? 'publicSections')
          then true
        else coalesce(project.details #> '{publicSections,evidence}' = 'true'::jsonb, false)
      end as show_evidence,
      case
        when jsonb_typeof(project.details) = 'object' and not (project.details ? 'publicSections')
          then true
        else coalesce(project.details #> '{publicSections,documents}' = 'true'::jsonb, false)
      end as show_documents
  ) vis
  cross join lateral (
    select
      case
        when not (vis.details_valid and vis.page_public and vis.show_results and project.details ? 'accomplishment')
          then null::jsonb
        when coalesce(jsonb_typeof(project.details -> 'accomplishment') <> 'array', true)
          then 'null'::jsonb
        when exists (
          select 1
          from jsonb_array_elements(project.details -> 'accomplishment') as acc(item)
          where not (
            jsonb_typeof(acc.item) = 'object'
            and coalesce(jsonb_typeof(acc.item -> 'value') = 'string', false)
            and coalesce(jsonb_typeof(acc.item -> 'label') = 'string', false)
          )
        )
          then 'null'::jsonb
        else coalesce((
          select jsonb_agg(
            jsonb_build_object('value', acc.item -> 'value', 'label', acc.item -> 'label')
            order by acc.ord
          )
          from jsonb_array_elements(project.details -> 'accomplishment') with ordinality as acc(item, ord)
        ), '[]'::jsonb)
      end as accomplishment,
      case
        when not (vis.details_valid and vis.page_public and vis.show_documents and project.details ? 'documents')
          then null::jsonb
        when coalesce(jsonb_typeof(project.details -> 'documents') <> 'array', true)
          then 'null'::jsonb
        when exists (
          select 1
          from jsonb_array_elements(project.details -> 'documents') as doc(item)
          where not (
            jsonb_typeof(doc.item) = 'object'
            and coalesce(jsonb_typeof(doc.item -> 'id') = 'string', false)
            and coalesce(jsonb_typeof(doc.item -> 'label') = 'string', false)
            and (not (doc.item ? 'filePath') or coalesce(jsonb_typeof(doc.item -> 'filePath') = 'string', false))
          )
        )
          then 'null'::jsonb
        else coalesce((
          select jsonb_agg(
            jsonb_build_object('id', doc.item -> 'id', 'label', doc.item -> 'label')
            || case when doc.item ? 'filePath'
              then jsonb_build_object('filePath', doc.item -> 'filePath')
              else '{}'::jsonb end
            order by doc.ord
          )
          from jsonb_array_elements(project.details -> 'documents') with ordinality as doc(item, ord)
        ), '[]'::jsonb)
      end as documents
  ) nested
  cross join lateral (
    select case
      when vis.details_valid and vis.card_meta_visible
      then public.project_receipt_ids(project.details)
      else array[]::text[]
    end as ids
  ) links
  cross join lateral (
    select
      jsonb_agg(expense.receipt order by array_position(links.ids, expense.receipt))
        filter (where vis.page_public) as receipts,
      sum(expense.amount_cents) as total
    from public.expenses expense
    where expense.term_id = term.id and expense.council_id = term.council_id
      and expense.status = 'Published' and expense.receipt = any(links.ids)
  ) spend
  where term.id = p_term_key and project.published;
$$;

-- Exact project amounts are masked on the server before reaching visitors.
-- Restrict this projection to service_role atomically inside this transaction
-- so no public, anon, authenticated, or clearance role can execute it even transiently.
revoke all on function public.public_project_details(text)
  from public, anon, authenticated, service_role, fte_clearance_runtime, fte_clearance_operator;
grant execute on function public.public_project_details(text) to service_role;

notify pgrst, 'reload schema';
commit;
