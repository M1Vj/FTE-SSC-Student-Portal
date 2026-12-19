import type { Page } from "@playwright/test";
import { buildKitRuntime } from "./kit-runtime.mjs";

let runtime: Promise<string> | undefined;

export async function mountDialogHelp(page: Page) {
  runtime ??= buildKitRuntime();
  await page.goto("about:blank");
  await page.setContent('<main class="admin-shell"><div id="root"></div></main>');
  await page.addScriptTag({ path: await runtime });
  await page.addScriptTag({
    content: `const {React:R,components:C,render}=window.kit; const h=R.createElement;
function Demo(){const [open,setOpen]=R.useState(false);return h('div',null,
h('button',{'data-testid':'kit-open-dialog',onClick:()=>setOpen(true)},'Open dialog'),
h(C.Dialog,{open,onOpenChange:setOpen,title:'Add project'},h('div',{style:{minHeight:240,paddingTop:80}},h(C.HelpTip,{id:'finances.balance'}))));}
render(h(Demo));`,
  });
  await page.getByTestId("kit-open-dialog").waitFor();
}
