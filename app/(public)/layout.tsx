import type { ReactNode } from "react";
import { PublicShell } from "@/components/public/public-shell";
import { PublicCopyProvider } from "@/components/public/public-copy";
import { visibleNavigableSections } from "@/domain/home-sections";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { footerActivity } from "@/domain/site-activity";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import type { SiteSettings } from "@/domain/site-settings";
import "./static-navigation.css";

export const revalidate = 300;

function pickPublicCopySettings(settings: SiteSettings): SiteSettings {
  const publicCopy: SiteSettings = { ...settings };
  delete publicCopy.attendancePrivacyNotice;
  delete publicCopy.attendancePrivacyNoticeAvailable;
  delete publicCopy.studentDetailPlaceholders;
  delete publicCopy.studentDetailPlaceholdersAvailable;
  delete publicCopy.optionListsAvailable;
  delete publicCopy.version;
  return publicCopy;
}

export default async function PublicLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ term?: string }>;
}) {
  const [terms, currentTerm, settings, activity] = await Promise.all([
    // Keep access/contact routes reachable during dependency outages.
    // Empty navigation is honest; fixture semesters are not live evidence.
    publicBoardRepository.getPublishedTerms().catch(() => []),
    publicBoardRepository.getCurrentPublishedTerm().catch(() => undefined),
    getRenderedSiteSettings(),
    // A failed or unready stamp read renders the footer without the line.
    publicBoardRepository
      .getPublicSiteActivity()
      .then(footerActivity)
      .catch(() => null),
  ]);
  const requestedTerm = (await params)?.term;
  const selectedTerm = terms.find((term) => term.slug === requestedTerm) ?? currentTerm;

  return (
    <PublicCopyProvider settings={pickPublicCopySettings(settings)}>
      <PublicShell
        terms={terms}
        currentTerm={selectedTerm}
        sections={visibleNavigableSections(settings.sections)}
        activity={activity}
      >
        {children}
      </PublicShell>
    </PublicCopyProvider>
  );
}
