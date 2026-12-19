export type SdgGoal = {
  number: number;
  shortName: string;
  color: string;
};

export const SDG_GOALS: readonly SdgGoal[] = [
  { number: 1, shortName: "No Poverty", color: "#E5243B" },
  { number: 2, shortName: "Zero Hunger", color: "#DDA63A" },
  { number: 3, shortName: "Good Health and Well-Being", color: "#4C9F38" },
  { number: 4, shortName: "Quality Education", color: "#C5192D" },
  { number: 5, shortName: "Gender Equality", color: "#FF3A21" },
  { number: 6, shortName: "Clean Water and Sanitation", color: "#26BDE2" },
  { number: 7, shortName: "Affordable and Clean Energy", color: "#FCC30B" },
  { number: 8, shortName: "Decent Work and Economic Growth", color: "#A21942" },
  { number: 9, shortName: "Industry, Innovation and Infrastructure", color: "#FD6925" },
  { number: 10, shortName: "Reduced Inequalities", color: "#DD1367" },
  { number: 11, shortName: "Sustainable Cities and Communities", color: "#FD9D24" },
  { number: 12, shortName: "Responsible Consumption and Production", color: "#BF8B2E" },
  { number: 13, shortName: "Climate Action", color: "#3F7E44" },
  { number: 14, shortName: "Life Below Water", color: "#0A97D9" },
  { number: 15, shortName: "Life on Land", color: "#56C02B" },
  { number: 16, shortName: "Peace, Justice and Strong Institutions", color: "#00689D" },
  { number: 17, shortName: "Partnerships for the Goals", color: "#19486A" },
];

export const MAX_SDGS = 5;

export function sdgGoal(number: number): SdgGoal | undefined {
  return SDG_GOALS.find((goal) => goal.number === number);
}
