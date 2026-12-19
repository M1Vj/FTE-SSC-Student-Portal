import type { Payable } from "./payments";

/** Synthetic accounts only. Used solely by the explicitly local sandbox. */
export function newPayable(): Payable {
  return {
    id: "",
    version: 0,
    title: "",
    slug: "",
    description: "",
    category: "Contributions",
    coverUrl: "",
    status: "draft",
    opensAt: "",
    closesAt: "",
    pricing: "fixed",
    priceCents: 10000,
    minimumCents: 10000,
    optionGroups: [],
    variants: [],
    maxQuantity: 5,
    perPayerLimit: 10,
    goods: false,
    allowHalfPayment: false,
    identityFields: [
      { key: "studentId", required: true },
      { key: "name", required: true },
      { key: "program", required: true },
      { key: "year", required: true },
    ],
    extraFields: [],
    methods: [
      {
        id: "cash",
        kind: "cash",
        label: "Cash at the council office",
        accountName: "",
        accountNumber: "",
        instructions: "Ask an officer for a receipt.",
        qrUrl: "",
      },
    ],
    instructions: "",
    privacyContact: "",
    retentionNotice: "",
    privacyBasis: "consent",
    privacyBasisNotice: "",
    privacyRecipients: "",
    privacyNoticeUrl: "",
    privacyApproved: false,
  };
}
export function paymentFixtures(): Payable[] {
  const shirt: Payable = {
    ...newPayable(),
    id: "54b8845d-dd8b-47f6-ae1c-3835c4855aec",
    version: 1,
    title: "Org Shirt",
    slug: "org-shirt",
    category: "Apparel",
    status: "open",
    goods: true,
    description: "Choose your council shirt and submit your receipt for officer verification.",
    pricing: "variants",
    optionGroups: [
      { name: "Size", values: ["S", "M", "L"] },
      { name: "Type", values: ["Polo", "Round"] },
    ],
    variants: ["S", "M", "L"].flatMap((size) =>
      ["Polo", "Round"].map((type) => ({
        id: `${size}-${type}`,
        options: [size, type],
        priceCents: type === "Polo" ? 45000 : 30000,
        stock: 100,
      })),
    ),
    methods: [
      {
        id: "gcash",
        kind: "gcash",
        label: "GCash",
        accountName: "SYNTHETIC COUNCIL — TEST ONLY",
        accountNumber: "TEST-ACCOUNT",
        instructions: "Sandbox only. Do not transfer real money.",
        qrUrl: "",
      },
      ...newPayable().methods,
    ],
    instructions: "Keep your reference code. Goods are released after verification.",
    privacyContact: "Synthetic council privacy contact: privacy@example.invalid",
    retentionNotice: "Synthetic sandbox records last only for the running test server.",
    privacyApproved: true,
    privacyBasisNotice:
      "Synthetic optional purchase; consent for test data only. Ask the test council desk about alternatives and withdrawal.",
    privacyRecipients: "Synthetic local test officers; no hosted processing in this sandbox.",
    privacyNoticeUrl: "https://example.invalid/privacy-test-only",
  };
  return [
    shirt,
    {
      ...shirt,
      id: "a4e1bde8-0383-48ee-adc9-8de045b32165",
      title: "Council contribution",
      description:
        "Make a contribution to the council and submit your receipt for officer verification.",
      instructions: "Keep your reference code to check whether your contribution is verified.",
      slug: "council-contribution",
      category: "Contributions",
      goods: false,
      pricing: "contribution",
      optionGroups: [],
      variants: [],
      minimumCents: 5000,
      maxQuantity: 1,
    },
    {
      ...shirt,
      id: "ab4794de-9967-4dc8-ae0f-77bdb9521b19",
      title: "Draft payable",
      slug: "draft-payable",
      status: "draft",
    },
  ];
}
