type AttendanceStatus = "Present" | "Late" | "Excused" | "Unexcused" | undefined;
export type AttendanceBreakdown = ReturnType<typeof attendanceBreakdown>;

export function attendanceBreakdown(
  statuses: readonly AttendanceStatus[],
  aggregate?: Readonly<{ heldCount: number; attendedCount: number }>,
) {
  const total = aggregate?.heldCount ?? statuses.length;
  const hasDetails = statuses.some((status) => status !== undefined);
  const present = hasDetails
    ? statuses.filter((status) => status === "Present" || status === "Late").length
    : (aggregate?.attendedCount ?? 0);
  const excused = statuses.filter((status) => status === "Excused").length;
  const unexcused = statuses.filter((status) => status === "Unexcused").length;
  const categories = [
    { key: "present", label: "Present", count: present },
    { key: "excused", label: "Excused", count: excused },
    { key: "unexcused", label: "Unexcused", count: unexcused },
    { key: "unrecorded", label: "Not recorded", count: total - present - excused - unexcused },
  ].map((category) => ({
    ...category,
    percentage: total ? Math.floor((category.count * 100) / total) : 0,
  }));
  if (total) {
    const remaining = 100 - categories.reduce((sum, category) => sum + category.percentage, 0);
    const ranked = categories
      .map((category, index) => ({ index, remainder: (category.count * 100) % total }))
      .sort((left, right) => right.remainder - left.remainder || left.index - right.index);
    for (let index = 0; index < remaining; index++) categories[ranked[index].index].percentage++;
  }
  return { total, categories };
}
