export type BrandAccent = {
  id: string;
  name: string;
  lime: string;
  strong: string;
  soft: string;
  ink: string;
};

export const BRAND_ACCENTS: BrandAccent[] = [
  { id: "lime", name: "Lima TCP", lime: "#cdeb7c", strong: "#bade5b", soft: "#eef8d6", ink: "#33490f" },
  { id: "mint", name: "Menta", lime: "#9be9c8", strong: "#7cdcb4", soft: "#e2f8ee", ink: "#124b36" },
  { id: "sky", name: "Cielo", lime: "#a8d5ff", strong: "#88c4fc", soft: "#e6f3ff", ink: "#133d6b" },
  { id: "peach", name: "Durazno", lime: "#ffd09b", strong: "#f8bc77", soft: "#fff1e0", ink: "#6a3a08" },
  { id: "lavender", name: "Lavanda", lime: "#d8c2ff", strong: "#c4a5fa", soft: "#f2ebff", ink: "#3d1e75" },
  { id: "amber", name: "Dorado", lime: "#f8de7e", strong: "#f0cf56", soft: "#fef7dc", ink: "#5c4305" },
];

export const DEFAULT_BRAND_COLOR = BRAND_ACCENTS[0].lime;

export function resolveBrandAccent(primaryColor?: string | null): BrandAccent {
  if (!primaryColor) return BRAND_ACCENTS[0];
  const lower = primaryColor.trim().toLowerCase();
  return BRAND_ACCENTS.find((a) => a.lime.toLowerCase() === lower) ?? BRAND_ACCENTS[0];
}
