import { expect, test } from "@playwright/test";
import { buildKitRuntime } from "./helpers/kit-runtime.mjs";
let runtimePath: string;
// Real React lifecycle coverage. Only Next navigation is stubbed; hooks, DOM,
// native dialogs, event batching and effect dependencies use the browser runtime.
test.describe("round5 behavioral regressions", () => {
  test("a reason dialog enforces its configured cap while keeping refused text", async ({
    page,
  }) => {
    await mount(
      page,
      `window.reasons=[];render(h(C.ReasonDialog,{open:true,onOpenChange:()=>{},title:'Void expense',summary:'Review this expense.',confirmLabel:'Void expense',tone:'danger',maxLength:200,onConfirm:reason=>{window.reasons.push(reason)}}));`,
    );
    const reason = page.getByLabel(/^Reason/);
    await expect(reason).toHaveAttribute("maxlength", "200");
    await expect(page.locator(".admin-kit-field__hint")).toContainText(
      "Saved in history with your name.",
    );
    await expect(page.locator(".admin-kit-field__counter")).toHaveCount(0);
    await reason.fill("x".repeat(159));
    await expect(page.locator(".admin-kit-field__counter")).toHaveCount(0);
    await reason.fill("x".repeat(160));
    await expect(page.locator(".admin-kit-field__counter")).toHaveText("160/200");
    await reason.evaluate((element) => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(element, "x".repeat(201));
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.getByRole("button", { name: "Void expense", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("under 200");
    await expect(reason).toHaveValue("x".repeat(201));
    expect(await page.evaluate("window.reasons")).toEqual([]);
    await reason.fill("x".repeat(200));
    await page.getByRole("button", { name: "Void expense", exact: true }).click();
    await expect(reason).toHaveValue("");
    expect(await page.evaluate("window.reasons")).toEqual(["x".repeat(200)]);
  });
  test("R5-A19 multiple validation messages for one field have distinct entries", async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("same key")) warnings.push(message.text());
    });
    await mount(
      page,
      `function App(){const [both,setBoth]=R.useState(true);return h('div',null,h(C.ErrorSummary,{errors:both?[{fieldId:'reason',message:'Required reason'},{fieldId:'reason',message:'Reason too short'}]:[{fieldId:'reason',message:'Reason too short'}]}),h('button',{onClick:()=>setBoth(false)},'Resolve required'))}render(h(App));`,
    );
    await expect(page.getByRole("alert").getByRole("link")).toHaveCount(2);
    expect(warnings).toEqual([]);
    await page.getByRole("button", { name: "Resolve required" }).click();
    await expect(page.getByRole("alert").getByRole("link")).toHaveCount(1);
    await expect(page.getByRole("alert")).toContainText("Reason too short");
  });
  test("ART4 canonical empty states share centered geometry and forty-pixel padding", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h(C.EmptyState,{title:'No projects',description:'Add a project.'}));`,
    );
    await page.addStyleTag({
      path:
        !process.env.CI && process.env.KIT4_STYLE_SUBJECT === "old"
          ? (process.env.KIT4_STYLE_BASELINE ??
            "tmp/admin-loop/baselines/empty-admin-kit.css.before")
          : "styles/admin-kit.css",
    });
    const state = page.locator(".admin-kit-empty-state");
    const geometry = await state.evaluate((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const icon = el.querySelector(".admin-kit-empty-state__icon")!.getBoundingClientRect();
      return {
        alignment: style.justifyItems,
        padding: style.paddingBlockStart,
        border: style.borderTopWidth,
        iconWidth: icon.width,
        centered: Math.abs(icon.left + icon.right - (box.left + box.right)) / 2,
      };
    });
    expect(geometry.alignment).toBe("center");
    expect(geometry.padding).toBe("40px");
    expect(geometry.border).toBe("0px");
    expect(geometry.iconWidth).toBe(40);
    expect(geometry.centered).toBeLessThanOrEqual(1);
  });
  test("R5-B2 footer discard retains the dirty guard and return focus", async ({ page }) => {
    await mount(
      page,
      `function App(){const [open,setOpen]=R.useState(true);return h(C.UnsavedChangesProvider,null,h(C.Dialog,{open,onOpenChange:setOpen,title:'Edit record',footer:h(C.FormActions,{dirty:true,onCancel:()=>setOpen(false)})},h('input',{defaultValue:'Draft'})))}render(h(App));`,
    );
    const guarded = () =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    await expect.poll(guarded).toBe(true);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Stay", exact: true })).toBeFocused();
    await expect.poll(guarded).toBe(true);
    await page.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await expect(page.getByRole("textbox")).toHaveValue("Draft");
  });
  test("R5-E1 the load-error state announces itself and offers Retry", async ({ page }) => {
    await mount(
      page,
      `window.retried=0;render(h(C.LoadError,{what:'records',onRetry:()=>{window.retried++}}));`,
    );
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Could not load records");
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { retried: number }).retried))
      .toBe(1);
  });
  test("R5-B12 summary text is not repeated through an alert label", async ({ page }) => {
    await mount(
      page,
      `render(h(C.ErrorSummaryHandle,{errors:[{id:'field',message:'Required'}]}));`,
    );
    await expect(page.getByRole("alert")).not.toHaveAttribute("aria-label", /.+/);
  });
  test("R5-B13 loading status remains eligible for announcements", async ({ page }) => {
    await mount(page, `render(h(C.LoadingRegion,{label:'Fetching records'}));`);
    await expect(page.getByRole("status")).not.toHaveAttribute("aria-busy", "true");
  });
  test("R5-B14 mobile row titles do not add headings", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await mount(
      page,
      `render(h(C.DataTable,{caption:'Projects',rows:[{id:'one',name:'Library'}],rowKey:r=>r.id,columns:[{key:'name',header:'Name',primary:true,cell:r=>r.name}]}));`,
    );
    await page.evaluate(() => {
      const meta = document.createElement("meta");
      meta.name = "viewport";
      meta.content = "width=device-width, initial-scale=1";
      document.head.append(meta);
    });
    expect(await page.getByRole("heading", { name: "Library", exact: true }).count()).toBe(0);
    // At phone width the admin stylesheet hides the desktop table and shows the
    // card list, so assert against the node a sighted phone user actually reads.
    await expect(page.getByText("Library", { exact: true }).first()).toBeHidden();
    await expect(
      page.getByRole("list", { name: "Projects" }).getByText("Library", { exact: true }),
    ).toBeVisible();
  });
  test("R5-B15 empty tables retain their required caption", async ({ page }) => {
    await mount(
      page,
      `render(h(C.DataTable,{caption:'Project register',rows:[],rowKey:r=>r.id,columns:[]}));`,
    );
    await expect(page.getByRole("region", { name: "Project register", exact: true })).toBeVisible();
  });
  test("R5-A15 inline destructive actions preserve danger styling", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mount(
      page,
      `render(h(C.PageToolbar,{secondaryActions:[{label:'Archive',href:'/admin/records',danger:true}]}));`,
    );
    await expect(page.getByRole("link", { name: "Archive", exact: true }).first()).toHaveClass(
      /adm-btn--danger-ghost/,
    );
  });
  test("R5-B19 supplied filtered result counts are announced", async ({ page }) => {
    await mount(
      page,
      `render(h(C.PageToolbar,{resultCount:3,search:{label:'Search records',value:'',onChange:()=>{}}}));`,
    );
    await expect(page.getByRole("status")).toHaveText("3 results");
  });
  test("R5-B5 Help permits Tab to leave its nonmodal panel", async ({ page }) => {
    await mount(page, `render(h(C.HelpTip,{id:'finances.balance'}));`);
    await page.getByRole("button", { name: "About Balance", exact: true }).click();
    await page.keyboard.press("Tab");
    await expect(page.locator("#after")).toBeFocused();
  });
  test("R5-B25 standalone discard initially focuses Stay", async ({ page }) => {
    await mount(page, `render(h(C.FormActions,{dirty:true,onCancel:()=>{}}));`);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Stay", exact: true })).toBeFocused();
  });
  test("R5-B26 custom submit links cannot activate during a save", async ({ page }) => {
    await mount(page, `render(h(C.FormActions,{saving:true},h('a',{href:'#leak'},'Navigate')));`);
    await page.locator("a").focus();
    await page.keyboard.press("Enter");
    expect(page.url()).not.toContain("#leak");
  });
  test("R5-A20/B18 history reuses its date formatter across rows", async ({ page }) => {
    await page.goto("about:blank");
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({
      content: `window.formats=0;Intl.DateTimeFormat=new Proxy(Intl.DateTimeFormat,{construct(target,args){window.formats++;return Reflect.construct(target,args)}});`,
    });
    await page.addScriptTag({
      path: runtimePath,
    });
    await page.addScriptTag({
      content: `const {React:R,components:C,render}=window.kit;render(R.createElement(C.HistoryView,{entityKind:'record',entityId:'one',load:async()=>({events:Array.from({length:25},(_,i)=>({id:String(i),label:'Event '+i,actor:'Officer',at:'2026-10-03T00:00:00Z'})),nextCursor:null})}));`,
    });
    await expect(page.locator(".adm-history-list__event")).toHaveCount(25);
    expect(await page.evaluate("window.formats")).toBeLessThanOrEqual(3);
  });
  test("R5-B6 a caller without a panel label still gets a named nonmodal panel", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h(C.Popover,{trigger:h('button',null,'Open options')},h('p',null,'Choose an option')));`,
    );
    await page.getByRole("button", { name: "Open options", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Options", exact: true })).toBeVisible();
  });
  test("R5-B17 a scroll burst reads tour geometry only once per frame", async ({ page }) => {
    await mount(
      page,
      `function Controller(){const {start}=C.useTour();return h('button',{onClick:()=>start()},'Replay')}const anchors=C.tours['ui-kit'].steps.map((step,i)=>h('button',{'data-tour':step.target.match(/data-tour=["']([^"']+)/)?.[1],key:i},'Anchor '+i));render(h(C.TourProvider,null,h(Controller),...anchors));`,
    );
    await page.getByRole("button", { name: "Replay", exact: true }).click();
    await expect(page.locator(".adm-tour__pop")).toBeVisible();
    const reads = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const original = Element.prototype.getBoundingClientRect;
      let reads = 0;
      Element.prototype.getBoundingClientRect = function () {
        reads++;
        return original.call(this);
      };
      try {
        for (let i = 0; i < 100; i++) window.dispatchEvent(new Event("scroll"));
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return reads;
      } finally {
        Element.prototype.getBoundingClientRect = original;
      }
    });
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(20);
  });
  test("closing panels immediately leave the accessibility tree", async ({ page }) => {
    await mount(page, `render(h(C.HelpTip,{id:'finances.balance'}));`);
    await page.getByRole("button", { name: "About Balance", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Balance", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.getByRole("dialog", { name: "Balance", exact: true }).count()).toBe(0);
    await expect(page.getByRole("button", { name: "About Balance", exact: true })).toBeFocused();
  });
  test("R5-B16 unavailable Previous stays discoverable and cannot navigate", async ({ page }) => {
    await mount(
      page,
      `window.changed=0;render(h(C.LegacyPagination,{page:1,pageCount:3,onPageChange:()=>window.changed++}));`,
    );
    const previous = page.getByRole("button", { name: "Previous page", exact: true });
    await expect(previous).toHaveAttribute("aria-disabled", "true");
    await previous.focus();
    await expect(previous).toBeFocused();
    await previous.press("Enter");
    expect(await page.evaluate("window.changed")).toBe(0);
  });
  test("R5-B22 explicit reason refusal preserves the draft and shows its error", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h(C.ReasonDialog,{open:true,onOpenChange:()=>{},title:'Correct record',summary:'Review',confirmLabel:'Save',tone:'primary',onConfirm:async()=>({ok:false,error:'Correction refused'})}));`,
    );
    await page
      .getByRole("textbox", { name: "Reason", exact: true })
      .fill("Keep this reason on refusal");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Correction refused");
    await expect(page.getByRole("textbox", { name: "Reason", exact: true })).toHaveValue(
      "Keep this reason on refusal",
    );
  });
  test("required text, select and reason names equal their label text exactly", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h('div',null,h(C.TextField,{label:'Project name',required:true}),h(C.SelectField,{label:'Term',required:true},h('option',{value:'one'},'First term'))));`,
    );
    await expect(page.getByRole("textbox", { name: "Project name", exact: true })).toHaveAttribute(
      "aria-required",
      "true",
    );
    await expect(page.getByRole("combobox", { name: "Term", exact: true })).toHaveAttribute(
      "aria-required",
      "true",
    );
    await mount(
      page,
      `render(h(C.ReasonDialog,{open:true,onOpenChange:()=>{},title:'Correct record',summary:'Review',confirmLabel:'Save',tone:'primary',onConfirm:()=>{}}));`,
    );
    await expect(page.getByRole("textbox", { name: "Reason", exact: true })).toBeVisible();
  });
  test("R5-B8 history restoration has a bounded recovery and retains the draft", async ({
    page,
  }) => {
    await mount(
      page,
      `history.replaceState({key:'form'},'',location.href);window.moves=0;history.go=()=>window.moves++;function Child(){C.useUnsavedChangesGuard(true);return h('textarea',{defaultValue:'Unsaved draft'})}render(h(C.UnsavedChangesProvider,null,h(Child)));`,
    );
    await expect(page.getByRole("textbox")).toHaveValue("Unsaved draft");
    await page.evaluate(() =>
      window.dispatchEvent(new PopStateEvent("popstate", { state: { key: "destination" } })),
    );
    const dialog = page.getByRole("dialog", { name: "Leave without saving?", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("alert")).toContainText("draft is still here");
    await expect(dialog.getByRole("button", { name: "Leave", exact: true })).toBeEnabled();
    expect(await page.evaluate("window.moves")).toBeLessThanOrEqual(2);
    await dialog.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("textbox")).toHaveValue("Unsaved draft");
  });
  test("R5-B4 toolbar navigation uses the unsaved-changes confirmation", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mount(
      page,
      `function Child(){C.useUnsavedChangesGuard(true);return h(C.PageToolbar,{secondaryActions:[{label:'Open records',href:'/admin/records'}]})}render(h(C.UnsavedChangesProvider,null,h(Child)));`,
    );
    await page.getByRole("link", { name: "Open records", exact: true }).first().click();
    await expect(
      page.getByRole("dialog", { name: "Leave without saving?", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Stay", exact: true })).toBeFocused();
  });
  test("R5-A17 destructive depth-one dialogs fall back to a visible safe Close", async ({
    page,
  }) => {
    await mount(
      page,
      `const view={id:'delete',title:'Review deletion',body:h('p',null,'Permanent action'),footer:h('button',null,'Delete')};render(h(C.DialogStack,{open:true,onOpenChange:()=>{},initialFocus:'cancel',stack:{stack:[view],current:view,depth:1,pop:()=>{}}}));`,
    );
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  });
  test("native showModal runs on open and the dialog name excludes Help", async ({ page }) => {
    await page.goto("about:blank");
    await page.setContent('<div id="root"></div><button id="opener">Open</button>');
    await page.addScriptTag({
      path: runtimePath,
    });
    await page.addScriptTag({
      content: `window.opens=0;const original=HTMLDialogElement.prototype.showModal;HTMLDialogElement.prototype.showModal=function(){window.opens++;original.call(this)};document.getElementById('opener').focus();const {React:R,components:C,render}=window.kit;render(R.createElement(C.Dialog,{open:true,onOpenChange:()=>{},title:'Correct record',help:'ui-kit.dialog'},'Body'));`,
    });
    await expect(page.getByRole("dialog", { name: "Correct record", exact: true })).toBeVisible();
    expect(await page.evaluate("window.opens")).toBe(1);
  });
  test.beforeAll(async () => {
    runtimePath = await buildKitRuntime();
  });
  async function mount(page: import("@playwright/test").Page, source: string) {
    await page.goto("about:blank");
    await page.setContent(
      '<main class="admin-shell"><h1 id="admin-page-title" tabindex="-1">Kit tests</h1><div id="root"></div><button id="after">After</button></main>',
    );
    await page.addScriptTag({
      path: runtimePath,
    });
    await page.addScriptTag({
      content: `const {React:R,components:C,render}=window.kit; const h=R.createElement; ${source}`,
    });
  }
  test("R5-A1/A2 correction guards concurrent saves, retains rejected drafts and links unique errors", async ({
    page,
  }) => {
    await mount(
      page,
      `window.calls=0; window.reject=null; const save=()=>{window.calls++;return new Promise((_,reject)=>window.reject=reject)};render(h('div',null,h(C.ReviewCorrection,{changes:[],onSave:save}),h(C.ReviewCorrection,{changes:[],onSave:save})));`,
    );
    const reasons = page.getByRole("textbox");
    await expect(reasons).toHaveCount(2);
    expect(await reasons.evaluateAll((els) => new Set(els.map((el) => el.id)).size)).toBe(2);
    await reasons.first().fill("Correct this audited record");
    await page
      .getByRole("button", { name: "Save correction" })
      .first()
      .evaluate((el) => {
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    expect(await page.evaluate("window.calls")).toBe(1);
    await page.evaluate("window.reject(new Error('Correction refused'))");
    await expect(page.getByRole("alert")).toHaveText("Correction refused");
    await expect(reasons.first()).toHaveValue("Correct this audited record");
    await expect(reasons.first()).toBeFocused();
    expect(
      await reasons.first().evaluate((el) =>
        el
          .getAttribute("aria-describedby")!
          .split(" ")
          .some((id) => document.getElementById(id)?.getAttribute("role") === "alert"),
      ),
    ).toBe(true);
    await reasons.first().fill("😀😀😀😀😀");
    await page.getByRole("button", { name: "Save correction" }).first().click();
    await expect(page.getByRole("alert")).toContainText("at least 10");
  });
  test("correction preserves an explicitly refused reason until a confirmed save", async ({
    page,
  }) => {
    await mount(
      page,
      `window.calls=0;window.saved=false;render(h(C.ReviewCorrection,{changes:[],onSave:async()=>{window.calls++;return window.saved}}));`,
    );
    const reason = page.getByRole("textbox");
    const save = page.getByRole("button", { name: "Save correction" });
    await reason.fill("Verified this correction against the original record");
    await save.click();
    await expect(save).toBeEnabled();
    await expect(reason).toHaveValue("Verified this correction against the original record");
    expect(await page.evaluate("window.calls")).toBe(1);
    await page.evaluate("window.saved=true");
    await save.click();
    await expect(reason).toHaveValue("");
    expect(await page.evaluate("window.calls")).toBe(2);
  });

  test("R5-A3 confirmation guards double activation and renders rejection", async ({ page }) => {
    await mount(
      page,
      `window.calls=0;render(h(C.ConfirmDialog,{open:true,onOpenChange:()=>{},title:'Delete record',description:'Permanent',danger:true,onConfirm:()=>{window.calls++;return new Promise((_,reject)=>window.reject=reject)}}));`,
    );
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.getByRole("button", { name: "Confirm" }).evaluate((el) => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(await page.evaluate("window.calls")).toBe(1);
    await page.evaluate("window.reject(new Error('Refused'))");
    await expect(page.getByRole("alert")).toContainText("did not go through");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm" })).toBeEnabled();
  });
  test("R5-A4/A7/B7 history preserves pages on inline loader rerenders and ignores stale entity requests", async ({
    page,
  }) => {
    await mount(
      page,
      `window.calls=[];const event=id=>({id,label:id,actor:'Officer',at:'2026-10-03T00:00:00Z'});function App(){const [count,setCount]=R.useState(0);const [id,setId]=R.useState('one');return h('div',null,h('button',{onClick:()=>setCount(count+1)},'Rerender'),h('button',{onClick:()=>setId('two')},'Change entity'),h(C.HistoryView,{entityKind:'record',entityId:id,load:cursor=>{window.calls.push([id,cursor]);if(cursor)return new Promise(resolve=>window.older=resolve);return Promise.resolve({events:[event(id)],nextCursor:id==='one'?'older':null})}}))}render(h(App));`,
    );
    await expect(page.locator(".adm-history-list__event")).toHaveCount(1);
    await page.getByRole("button", { name: "Older events" }).click();
    await page.getByRole("button", { name: "Rerender" }).click();
    expect(await page.evaluate("window.calls.length")).toBe(2);
    await page.evaluate(
      "window.older({events:[{id:'old',label:'old',actor:'Officer',at:'2026-10-03T00:00:00Z'}],nextCursor:'more'})",
    );
    await expect(page.locator(".adm-history-list__event")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Older events" })).toBeEnabled();
    await page.getByRole("button", { name: "Older events" }).click();
    await page.getByRole("button", { name: "Change entity" }).click();
    await expect(page.locator(".adm-history-list__event")).toHaveCount(1);
    await page.evaluate(
      "window.older({events:[{id:'stale',label:'stale',actor:'Officer',at:'2026-10-03T00:00:00Z'}],nextCursor:null})",
    );
    await expect(page.locator(".adm-history-list__event")).toContainText("two");
    await expect(page.locator(".adm-history-list__event")).not.toContainText("stale");
  });
  test("R5-A5 history never exposes a raw email fallback", async ({ page }) => {
    await mount(
      page,
      `render(h(C.HistoryView,{entityKind:'record',entityId:'private',preamble:h('p',null,'History context'),load:async()=>({events:[{id:'a',label:'Saved',actor:'private@example.invalid',at:'2026-10-03T00:00:00Z'},{id:'b',label:'Updated',actor:'other@example.invalid',actorDisplayName:'Student officer',at:'2026-10-03T00:00:00Z'}],nextCursor:null})}));`,
    );
    await expect(page.locator(".adm-history-list__event")).toHaveCount(2);
    await expect(page.locator("#root")).not.toContainText("@example.invalid");
    await expect(page.locator("#root")).toContainText("Student officer");
    await expect(page.locator("#root")).toContainText("History context");
  });
  test("R5-A9 empty cursor pages retain Older events and page successfully", async ({ page }) => {
    await mount(
      page,
      `render(h(C.HistoryView,{entityKind:'record',entityId:'cursor',load:async cursor=>({events:cursor?[{id:'a',label:'Recovered older event',actor:'Officer',at:'2026-10-03T00:00:00Z'}]:[],nextCursor:cursor?null:'next'})}));`,
    );
    await page.getByRole("button", { name: "Older events" }).click();
    await expect(page.locator(".adm-history-list__event")).toContainText("Recovered older event");
  });
  test("R5-A10 PendingButton honors disabled validation and blocks pending activation without dropping focus", async ({
    page,
  }) => {
    await mount(
      page,
      `window.calls=0;function App(){const [pending,setPending]=R.useState(false);return h('div',null,h(C.PendingButton,{pending:false,disabled:true,pendingLabel:'Saving',onClick:()=>window.calls++},'Invalid'),h(C.PendingButton,{pending,pendingLabel:'Saving',onClick:()=>{window.calls++;setPending(true)}},'Save'))}render(h(App));`,
    );
    await page.addStyleTag({ path: "styles/admin-kit.css" });
    const invalid = page.getByRole("button", { name: "Invalid" });
    await expect(invalid).toBeDisabled();
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.click();
    await expect(save).toBeFocused();
    await expect(save).toHaveAttribute("aria-disabled", "true");
    for (const [theme, background] of [
      ["light", "rgb(241, 241, 241)"],
      ["dark", "rgb(20, 33, 56)"],
    ]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await expect(invalid).toHaveCSS("background-color", background);
      await expect(save).toHaveCSS("background-color", background);
      await expect(save).toHaveCSS("opacity", "1");
    }
    await save.press("Enter");
    expect(await page.evaluate("window.calls")).toBe(1);
  });
  test("R5-A11 announcement survives save-component unmount", async ({ page }) => {
    await mount(
      page,
      `function Child({done}){const announce=C.useAnnounce();return h('button',{onClick:()=>{announce('Record saved');done()}},'Save')}function App(){const [shown,setShown]=R.useState(true);return shown?h(Child,{done:()=>setShown(false)}):h('p',null,'Complete')}render(h(App));`,
    );
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Record saved");
  });
  test("R5-A13/B14/B15 DataTable preserves empty context and does not turn every row into a heading", async ({
    page,
  }) => {
    await mount(
      page,
      `const columns=[{key:'name',header:'Name',primary:true,cell:r=>r.name}];render(h('div',null,h(C.DataTable,{caption:'Filtered projects',columns,rows:[],rowKey:r=>r.name,emptyVariant:'no-matches'}),h(C.DataTable,{caption:'Project list',columns,rows:[{name:'Project one'},{name:'Project two'}],rowKey:r=>r.name})));`,
    );
    await expect(page.locator('[data-variant="no-matches"]')).toContainText("No matches");
    await expect(page.locator('[role="region"][aria-label="Filtered projects"]')).toBeVisible();
    await expect(page.locator(".adm-data-table__mobile h3")).toHaveCount(0);
  });
  test("R5-A14 phone row retains metadata and status in its accessible description", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h(C.ScrollTable,{caption:'Records',columns:[{key:'name',heading:'Name',render:r=>r.name}],rows:[{name:'Record one'}],rowKey:r=>r.name,rowLabel:r=>'Open details for '+r.name,onRowClick:()=>{},mobile:{primary:r=>r.name,meta:()=> 'Budget · 3 October',trailing:()=>h('span',null,'Published')}}));`,
    );
    const row = page.locator(".adm-scroll-list__button");
    await expect(row).toHaveAccessibleDescription(/Budget.*Published/);
  });
  test("R5-A15/B3/B4/B19 search landmark scopes search, guards danger links and announces result counts", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mount(
      page,
      `render(h(C.PageToolbar,{label:'Projects',search:{label:'Search projects',placeholder:'Search',value:'',onChange:()=>{}},resultCount:3,secondaryActions:[{label:'Archive project',href:'/admin/records',danger:true}],primary:h('button',null,'New project')}));`,
    );
    const search = page.getByRole("search", { name: "Projects" });
    await expect(search.getByRole("searchbox")).toBeVisible();
    await expect(search.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("3 results");
    await expect(page.getByRole("link", { name: "Archive project" }).first()).toHaveClass(/danger/);
  });
  test("R5-B1/B5 sort and help allow Tab to leave their nonmodal panels", async ({ page }) => {
    await mount(
      page,
      `render(h('div',null,h(C.SortMenu,{options:[{value:'a',label:'Newest'},{value:'b',label:'Oldest'}],value:'a',onChange:()=>{}}),h(C.HelpTip,{id:'finances.balance'})));`,
    );
    await page.getByRole("button", { name: /^Sort/ }).click();
    await page.getByRole("menuitemradio").last().press("End");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByRole("button", { name: "About Balance" }).click();
    await page.keyboard.press("Tab");
    await expect(page.locator(".adm-popover__panel")).toHaveCount(0);
    await expect(page.locator("#after")).toBeFocused();
  });
  test("R5-B2/B25/B26 dirty FormActions reuse one modal and block child links during saves", async ({
    page,
  }) => {
    await mount(
      page,
      `function App(){const [open,setOpen]=R.useState(true);return h(C.Dialog,{open,onOpenChange:setOpen,title:'Edit record'},h(C.FormActions,{dirty:true,onCancel:()=>setOpen(false)},h('button',null,'Save')))}render(h(App));`,
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Stay" })).toBeFocused();
    await page.getByRole("button", { name: "Stay" }).click();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    await page.addScriptTag({
      content: "render(h(C.FormActions,{saving:true},h('a',{href:'#saved'},'Save link')));",
    });
    expect(
      await page
        .getByRole("link", { name: "Save link", includeHidden: true })
        .evaluate((el) => !!el.closest("[inert]")),
    ).toBe(true);
  });
  test("R5-B10 unknown help never crashes the surrounding page", async ({ page }) => {
    await mount(
      page,
      `render(h('div',null,h(C.HelpTip,{id:'misspelled-help-id'}),h('p',null,'Page survives')));`,
    );
    await expect(page.locator("#root")).toHaveText("Page survives");
  });
  test("R5-B11/B12/B13 error summary focuses once and loading announcements are not permanently busy", async ({
    page,
  }) => {
    await mount(
      page,
      `render(h('div',null,h(C.ErrorSummary,{errors:[{id:'reason',message:'Enter a reason'}]}),h('input',{id:'reason'}),h(C.LoadingRegion,{label:'Loading records'})));`,
    );
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(page.getByRole("status")).not.toHaveAttribute("aria-busy", "true");
  });
  test("R5-F2 a pushed DialogStack view takes focus and Back returns it", async ({ page }) => {
    await mount(
      page,
      `function App(){const stack=C.useDialogStack({id:'detail',title:'Record details',body:h('p',null,h('button',{onClick:()=>stack.push({id:'delete',title:'Delete record',body:h('p',null,'Confirm the deletion')})},'Delete\u2026'),h('p',null,'Detail body'))});return h(C.DialogStack,{open:true,onOpenChange:()=>{},stack})}render(h(App));`,
    );
    await expect(page.getByRole("heading", { name: "Record details" })).toBeFocused();
    await page.getByRole("button", { name: "Delete…" }).click();
    await expect(page.getByRole("heading", { name: "Delete record" })).toBeFocused();
    // Every pushed view stays mounted, so Back is non-destructive.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Record details" })).toBeFocused();
  });
  test("R5-A16 money enforces default nonnegative and bounded cents while explicit credits remain possible", async ({
    page,
  }) => {
    await mount(
      page,
      `window.values=[];render(h(C.MoneyField,{label:'Amount',valueCents:100,onCentsChange:c=>window.values.push(c)}));`,
    );
    const amount = page.getByRole("spinbutton", { name: "Amount" });
    await amount.fill("-1.00");
    await amount.blur();
    await expect(page.locator(".admin-kit-field__error")).toContainText("Negative");
    expect(await page.evaluate("window.values")).toEqual([]);
    await amount.fill("100000000.01");
    await amount.blur();
    await expect(page.locator(".admin-kit-field__error")).toContainText("at most");
    expect(await page.evaluate("window.values")).toEqual([]);
  });
  test("R5-F3/F4 dialog close grows to a 44px target at phone widths", async ({ page }) => {
    await mount(
      page,
      `render(h('div',null,h(C.Dialog,{open:true,onOpenChange:()=>{},title:'Correct record',help:'ui-kit.dialog',children:h('p',null,'Body')}),h(C.Sheet,{open:true,onOpenChange:()=>{},variant:'menu',title:'More actions',children:h('p',null,'Menu body')})));`,
    );
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addStyleTag({ path: "styles/admin-kit.css" });
    // The enter keyframe scales the dialog from .98, so a rect read mid-flight
    // is smaller than the resting target an officer actually touches.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const dialog = document.querySelector("dialog[open]");
          return dialog ? window.getComputedStyle(dialog).opacity === "1" : false;
        }),
      )
      .toBe(true);
    const measure = async (selector: string) =>
      page.evaluate((sel) => {
        const target = document.querySelector(sel);
        if (!target) return null;
        const box = target.getBoundingClientRect();
        return { width: Math.round(box.width), height: Math.round(box.height) };
      }, selector);
    // The kit always renders these controls, so the assertions are
    // unconditional: a missing node fails the test instead of skipping it.
    expect(await measure(".adm-help-tip")).toBeNull();
    const close = await measure(".adm-dialog__close");
    expect(close).not.toBeNull();
    expect(close!.height).toBe(44);
    expect(close!.width).toBe(44);
  });
});
