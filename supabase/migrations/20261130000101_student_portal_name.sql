alter table public.site_settings
  alter column board_title set default 'FTE SSC Student Portal',
  alter column tagline set default 'Student Portal',
  alter column primary_cta set default 'Explore the Student Portal';

-- Replace only the previous defaults in the FTE SSC council's stored copy.
update public.site_settings
set
  board_title = case board_title
    when 'FTE-SSC Transparency Board' then 'FTE SSC Student Portal'
    else board_title
  end,
  tagline = case tagline
    when 'Transparency Board' then 'Student Portal'
    else tagline
  end,
  primary_cta = case primary_cta
    when 'Explore the board' then 'Explore the Student Portal'
    else primary_cta
  end
where council_id = 'fte-ssc'
  and (
    board_title = 'FTE-SSC Transparency Board'
    or tagline = 'Transparency Board'
    or primary_cta = 'Explore the board'
  );
