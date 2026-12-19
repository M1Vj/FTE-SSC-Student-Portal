"use client";

import { createContext, useContext, type ReactNode } from "react";

export type AdminIdentityValue = {
  accountId?: string;
  isSuperAdmin?: boolean;
  displayName: string;
  email: string;
};

const AdminIdentityContext = createContext<AdminIdentityValue>({ displayName: "", email: "" });

export function AdminIdentityProvider({
  identity,
  children,
}: {
  identity: AdminIdentityValue;
  children?: ReactNode;
}) {
  return <AdminIdentityContext.Provider value={identity}>{children}</AdminIdentityContext.Provider>;
}

/** Opaque signed-in account context. Consumers must never put the email in storage keys. */
export function useAdminIdentity(): AdminIdentityValue {
  return useContext(AdminIdentityContext);
}

async function sha256Hex(input: string): Promise<string | null> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return null;
}

/** Stable opaque key for per-account storage. Never returns or stores the raw email. */
export async function opaqueAccountKey(accountId?: string): Promise<string | null> {
  if (!accountId) return null;
  const hex = await sha256Hex(`fte-admin-account:${accountId}`);
  return hex?.slice(0, 16) ?? null;
}
