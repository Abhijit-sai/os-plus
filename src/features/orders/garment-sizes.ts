export const garmentSizes = ["S", "M", "L", "XL", "2XL", "3XL"] as const;
export type GarmentSize = (typeof garmentSizes)[number];
