import { test } from "@playwright/test";

test("deep adversarial audit of spending and documents", async ({ page }) => {
  await page.goto("/?term=ay-2026-2027-first-semester");
  await page.waitForLoadState("networkidle");

  const results: Record<string, unknown> = {};

  // 1. Spending Explorer Audit
  results.spending = await page.evaluate(() => {
    const funds = document.getElementById("funds");
    const bar = document.getElementById("bar");
    const segments = bar ? Array.from(bar.querySelectorAll<HTMLElement>(".seg")) : [];
    const stack = document.getElementById("stack");
    const folders = stack ? Array.from(stack.querySelectorAll<HTMLElement>(".folder")) : [];
    const connectorSvg = document.getElementById("connectorSvg");
    const connectorPath = document.getElementById("connectorPath");
    const connectorDot = document.getElementById("connectorDot");
    const transactionsList = document.getElementById("funds-explorer-transactions-list");
    const transactions = transactionsList
      ? Array.from(transactionsList.querySelectorAll<HTMLElement>(".funds-transaction"))
      : [];
    const balanceFigure = document.querySelector(".balance-figure");
    const reconcileToggle = document.getElementById("reconcileToggle");
    const reconcileBody = document.getElementById("reconcileBody");

    const segData = segments.map((s) => ({
      category: s.dataset.category,
      style: s.getAttribute("style"),
      classes: s.className,
      text: s.innerText.trim(),
      computedColor: getComputedStyle(s).backgroundColor,
      computedFlex: getComputedStyle(s).flex,
      computedWidth: s.getBoundingClientRect().width,
      computedHeight: s.getBoundingClientRect().height,
    }));

    const folderData = folders.map((f) => {
      const mark = f.querySelector(".folder-mark");
      const name = f.querySelector<HTMLElement>(".folder-name")?.innerText.trim();
      const amount = f.querySelector<HTMLElement>(".folder-amount")?.innerText.trim();
      const style = getComputedStyle(f);
      return {
        category: f.dataset.category,
        classes: f.className,
        name,
        amount,
        computedBg: style.backgroundColor,
        computedBoxShadow: style.boxShadow,
        computedBorder: style.border,
        computedTransform: style.transform,
        computedMarkBg: mark ? getComputedStyle(mark).background : null,
      };
    });

    const connectorData = {
      svgVisible: connectorSvg ? getComputedStyle(connectorSvg).display !== "none" : false,
      svgRect: connectorSvg ? connectorSvg.getBoundingClientRect() : null,
      pathD: connectorPath ? connectorPath.getAttribute("d") : null,
      pathStroke: connectorPath ? getComputedStyle(connectorPath).stroke : null,
      dotCx: connectorDot ? connectorDot.getAttribute("cx") : null,
      dotCy: connectorDot ? connectorDot.getAttribute("cy") : null,
    };

    const txData = transactions.map((t) => {
      const title = t.querySelector<HTMLElement>("strong")?.innerText.trim();
      const meta = t.querySelector<HTMLElement>(".funds-transaction-meta")?.innerText.trim();
      const amount = t.querySelector<HTMLElement>(".funds-amount-value")?.innerText.trim();
      const receiptLink = t.querySelector(".funds-find-document")?.getAttribute("href");
      return { title, meta, amount, receiptLink };
    });

    return {
      fundsFound: !!funds,
      barFound: !!bar,
      segmentCount: segments.length,
      segData,
      stackFound: !!stack,
      folderCount: folders.length,
      folderData,
      connectorData,
      txCount: transactions.length,
      txData: txData.slice(0, 5),
      txListStyle: transactionsList
        ? {
            height: getComputedStyle(transactionsList).height,
            maxHeight: getComputedStyle(transactionsList).maxHeight,
            overflowY: getComputedStyle(transactionsList).overflowY,
          }
        : null,
      balanceFigureText: balanceFigure ? balanceFigure.textContent?.trim() : null,
      reconcileFound: !!reconcileToggle && !!reconcileBody,
      reconcileOpen: reconcileBody ? reconcileBody.classList.contains("open") : false,
    };
  });

  // Test category click interaction in Spending
  const secondSeg = page.locator("#bar .seg").nth(1);
  if ((await secondSeg.count()) > 0) {
    await secondSeg.click();
    await page.waitForTimeout(400);

    results.afterCategoryClick = await page.evaluate(() => {
      const activeSeg = document.querySelector("#bar .seg.active") as HTMLElement;
      const activeFolder = document.querySelector("#stack .folder.active") as HTMLElement;
      const pathD = document.getElementById("connectorPath")?.getAttribute("d");
      const connectorColor = document
        .getElementById("connectorSvg")
        ?.style.getPropertyValue("--connector-color");
      const financeLink = document.getElementById("financeLink");
      const financeLinkName = document.getElementById("financeLinkName")?.textContent?.trim();
      const financeLinkCount = document.getElementById("financeLinkCount")?.textContent?.trim();

      return {
        activeSegCategory: activeSeg ? activeSeg.dataset.category : null,
        activeFolderCategory: activeFolder ? activeFolder.dataset.category : null,
        pathD,
        connectorColor,
        financeLinkName,
        financeLinkCount,
        financeLinkColor: financeLink ? financeLink.style.getPropertyValue("--link-color") : null,
      };
    });
  }

  // 2. Documents Library Audit
  results.documents = await page.evaluate(() => {
    const docSection = document.getElementById("documents");
    const docTable = document.getElementById("docTable");
    const rows = docTable ? Array.from(docTable.querySelectorAll<HTMLElement>(".record-row")) : [];
    const searchInput = document.getElementById("public-documents-search") as HTMLInputElement;
    const scopeSelect = document.getElementById("public-documents-scope") as HTMLSelectElement;
    const sortTrigger = document.getElementById("docSortTrigger");
    const sortPopover = document.getElementById("docSortPopover");
    const sortOptions = sortPopover
      ? Array.from(sortPopover.querySelectorAll<HTMLElement>(".sort-option"))
      : [];
    const listRegion = document.querySelector<HTMLElement>(".public-documents-list-region");

    const rowData = rows.map((r) => {
      const title = r.querySelector<HTMLElement>("strong")?.innerText.trim();
      const type = r.querySelector<HTMLElement>(".record-type")?.innerText.trim();
      const date = r.querySelector<HTMLElement>(".record-date")?.innerText.trim();
      const action = r.querySelector<HTMLElement>(".record-open")?.innerText.trim();
      const isLinked = r.classList.contains("linked");
      const linkedMark = r.querySelector(".linked-mark");
      return { title, type, date, action, isLinked, hasLinkedMark: !!linkedMark };
    });

    const sortOptData = sortOptions.map((opt) => ({
      dataSort: opt.dataset.sort,
      icon: opt.querySelector<HTMLElement>(".option-ico")?.innerText.trim(),
      strong: opt.querySelector<HTMLElement>("strong")?.innerText.trim(),
      desc:
        opt.querySelector<HTMLElement>("span span")?.innerText.trim() ||
        opt.querySelector<HTMLElement>("span")?.innerText.trim(),
      check: opt.querySelector<HTMLElement>(".option-check")?.innerText.trim(),
      active: opt.classList.contains("active"),
    }));

    return {
      docSectionFound: !!docSection,
      docTableFound: !!docTable,
      listMaxHeight: listRegion ? getComputedStyle(listRegion).maxHeight : null,
      listOverflowY: listRegion ? getComputedStyle(listRegion).overflowY : null,
      rowCount: rows.length,
      rowData: rowData.slice(0, 6),
      searchInputFound: !!searchInput,
      scopeSelectFound: !!scopeSelect,
      scopeOptions: scopeSelect ? Array.from(scopeSelect.options).map((o) => o.text) : [],
      sortTriggerFound: !!sortTrigger,
      sortTriggerText: sortTrigger ? sortTrigger.innerText.trim() : null,
      sortPopoverFound: !!sortPopover,
      sortPopoverClasses: sortPopover ? sortPopover.className : null,
      sortPopoverOptionsCount: sortOptions.length,
      sortOptData,
      hasSingleScopeFilter: !!scopeSelect && !document.querySelector(".public-documents-tab"),
    };
  });

  // Test sort popover toggle
  const sortTrigger = page.locator("#docSortTrigger");
  if ((await sortTrigger.count()) > 0) {
    await sortTrigger.click();
    await page.waitForTimeout(200);

    results.sortPopoverOpenState = await page.evaluate(() => {
      const popover = document.getElementById("docSortPopover");
      if (!popover) return null;
      const rect = popover.getBoundingClientRect();
      const style = getComputedStyle(popover);
      return {
        className: popover.className,
        styleTop: popover.style.top,
        styleLeft: popover.style.left,
        computedDisplay: style.display,
        computedOpacity: style.opacity,
        computedPointerEvents: style.pointerEvents,
        computedZIndex: style.zIndex,
        rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
      };
    });
  }

  // Test document preview click
  const firstDocAction = page.locator(".record-open").first();
  if ((await firstDocAction.count()) > 0) {
    await firstDocAction.click();
    await page.waitForTimeout(400);

    results.dialogState = await page.evaluate(() => {
      const dialog = document.querySelector(".public-document-viewer-dialog, [role='dialog']");
      const modalMeta = document.querySelector(".document-modal-metadata, .modal-meta");
      const iframe = document.querySelector("iframe");
      const closeBtn = document.querySelector(
        ".responsive-dialog__close, .record-close, [aria-label*='Close']",
      );

      return {
        dialogFound: !!dialog,
        dialogClasses: dialog ? dialog.className : null,
        modalMetaFound: !!modalMeta,
        iframeFound: !!iframe,
        iframeSrc: iframe ? iframe.getAttribute("src") : null,
        closeBtnFound: !!closeBtn,
        closeBtnLabel: closeBtn ? closeBtn.getAttribute("aria-label") : null,
      };
    });
  }

  console.log("=== AUDIT RESULTS JSON ===");
  console.log(JSON.stringify(results, null, 2));
  console.log("=== END AUDIT RESULTS JSON ===");
});
