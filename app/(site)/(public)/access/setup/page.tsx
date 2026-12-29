import type { Metadata } from "next";
import { connection } from "next/server";
import { AccessSetupForm, SetupRecovery } from "@/components/public/access-setup-form";
import {
  OFFICER_SETUP_EXPIRED_MESSAGE,
  OFFICER_SETUP_UNAVAILABLE_MESSAGE,
  peekSetupToken,
} from "@/server/admin/admin-accounts";

export const metadata: Metadata = {
  title: "Set your password",
  description: "Choose a password to activate council access.",
};

export default async function AccessSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  await connection();
  const params = await searchParams;
  const raw = params.token;
  const token = typeof raw === "string" ? raw : "";
  const peek = await peekSetupToken(token);

  return (
    <div className="public-access-page">
      <section className="public-access-entry" aria-labelledby="public-access-setup-title">
        <div className="public-access-entry-panel">
          <div id="public-access-setup-panel" className="public-access-entry-panel-heading">
            <h1 id="public-access-setup-title" className="public-access-entry-kicker">
              Set your password
            </h1>
            <p>Choose a password to activate your council access.</p>
          </div>
          {peek.valid ? (
            <AccessSetupForm token={token} />
          ) : (
            <>
              <SetupRecovery />
              <p className="public-access-field-error" role="alert">
                {peek.unavailable
                  ? OFFICER_SETUP_UNAVAILABLE_MESSAGE
                  : OFFICER_SETUP_EXPIRED_MESSAGE}
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
