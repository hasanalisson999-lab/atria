export const AD_FORMAT_COOKIE = "atria-ad-format";
export const AD_FORMATS = ["all", "image", "video", "carousel"] as const;
export type AdFormatPreference = (typeof AD_FORMATS)[number];
export const isAdFormatPreference = (value: unknown): value is AdFormatPreference => typeof value === "string" && AD_FORMATS.includes(value as AdFormatPreference);
