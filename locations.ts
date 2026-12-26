export const cities: Record<string, Point> = {
  Bengaluru: [12.9716, 77.5946],
  Delhi: [28.6139, 77.209],
  Mumbai: [19.076, 72.8777],
  Pune: [18.5204, 73.8567],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
};
export type Point = [number, number];
export const examples: Record<string, { pickup: Point; name: string }> = {
  Bengaluru: { pickup: [13.04221, 77.61355], name: "Chaat Hub 1" },
  Mumbai: { pickup: [19.11535, 72.9464], name: "Dosa Express 2" },
  Delhi: { pickup: [28.5804, 77.20297], name: "Royal Point 3" },
  Hyderabad: { pickup: [17.33595, 78.45687], name: "Royal Corner 4" },
  Pune: { pickup: [18.49226, 73.90476], name: "Tadka Junction 5" },
  Chennai: { pickup: [13.00931, 80.24648], name: "Sweet House 6" },
};
