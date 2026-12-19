import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { demand } from "@/domain/payments";

export const SMTP_ADDRESS_DENIED = "This mail server address is not allowed.";
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  blocked.addSubnet(address, prefix, "ipv6");

function publicAddress(address: string): boolean {
  const family = isIP(address);
  // BlockList also applies IPv4 ranges to IPv4-mapped IPv6 addresses.
  return !!family && !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}
export function checkSmtpDestination(host: string, port: number) {
  demand([465, 587, 2525].includes(port), SMTP_ADDRESS_DENIED);
  if (isIP(host)) demand(publicAddress(host), SMTP_ADDRESS_DENIED);
}
export async function resolveSmtpDestination(host: string, port: number): Promise<string> {
  checkSmtpDestination(host, port);
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  demand(
    addresses.length > 0 && addresses.every(({ address }) => publicAddress(address)),
    SMTP_ADDRESS_DENIED,
  );
  return addresses[0].address;
}
