import type { Metadata } from "next";
import type { ReactNode } from "react";
import PublicLayout from "../(public)/layout";
import { PublicServiceFrame } from "@/components/public/public-service-frame";
import "../../../styles/payments.css";
import "../../../styles/payments-student.css";

export const metadata: Metadata = {
  title: "Council payments",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function PaymentLayout({ children }: { children: ReactNode }) {
  return (
    <PublicLayout params={Promise.resolve({})}>
      <PublicServiceFrame service="payment">{children}</PublicServiceFrame>
    </PublicLayout>
  );
}
