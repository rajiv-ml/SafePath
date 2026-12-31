import type { City, PublicReport } from "./road-reports";

// Fictional incidents at approximate city landmarks. Never persist these as submissions.
const locations: Record<City, [string, number, number][]> = {
  Delhi: [
    ["Connaught Place", 28.631, 77.216],
    ["Karol Bagh", 28.644, 77.188],
    ["India Gate", 28.613, 77.229],
    ["Rajendra Place", 28.642, 77.178],
    ["Khan Market", 28.6, 77.227],
    ["Mandi House", 28.625, 77.234],
    ["Daryaganj", 28.644, 77.241],
    ["Patel Nagar", 28.645, 77.169],
    ["Jor Bagh", 28.587, 77.213],
    ["Chanakyapuri", 28.593, 77.188],
    ["Pragati Maidan", 28.619, 77.243],
    ["Paharganj", 28.644, 77.212],
    ["Dhaula Kuan", 28.592, 77.162],
  ],
  Mumbai: [
    ["Bandra Reclamation", 19.049, 72.829],
    ["Santacruz East", 19.081, 72.849],
    ["Kurla West", 19.073, 72.879],
    ["Juhu Beach", 19.098, 72.827],
    ["Mahim Causeway", 19.042, 72.84],
    ["Sion Circle", 19.043, 72.864],
    ["Bandra Kurla Complex", 19.06, 72.866],
    ["Chembur Station", 19.062, 72.901],
    ["Vile Parle", 19.1, 72.844],
    ["Kalina", 19.079, 72.866],
    ["Ghatkopar Station", 19.086, 72.908],
  ],
  Bengaluru: [
    ["Trinity Circle", 12.973, 77.62],
    ["Brigade Road", 12.972, 77.607],
    ["Indiranagar, 100 Feet Road", 12.971, 77.641],
    ["Vidhana Soudha", 12.979, 77.591],
    ["Majestic", 12.977, 77.572],
    ["Shivajinagar", 12.986, 77.604],
    ["Lalbagh West Gate", 12.946, 77.58],
    ["Richmond Circle", 12.965, 77.595],
    ["Ulsoor Lake", 12.984, 77.625],
    ["Domlur", 12.96, 77.638],
    ["Koramangala, 5th Block", 12.935, 77.619],
    ["Malleswaram", 13.003, 77.57],
  ],
  Chennai: [
    ["Anna Salai, Thousand Lights", 13.061, 80.255],
    ["Marina Beach", 13.05, 80.282],
    ["Egmore Station", 13.078, 80.261],
    ["T. Nagar, Pondy Bazaar", 13.041, 80.237],
    ["Mylapore Tank", 13.033, 80.269],
    ["Nungambakkam Station", 13.062, 80.229],
    ["Chennai Central", 13.082, 80.275],
    ["Royapettah", 13.054, 80.266],
    ["Chetpet", 13.072, 80.242],
    ["Kilpauk", 13.083, 80.242],
  ],
};

const statuses: PublicReport["status"][] = [
  "submitted",
  "reviewing",
  "resolved",
  "submitted",
  "resolved",
  "reviewing",
  "closed",
  "resolved",
  "submitted",
  "reviewing",
];

export const demoReports: PublicReport[] = (
  Object.keys(locations) as City[]
).flatMap((city, group) =>
  locations[city].map(([road, lat, lng], index) => ({
    id: group * 15 + index + 1,
    city,
    road,
    lat,
    lng,
    status: statuses[(index + group) % statuses.length],
    at: new Date(Date.UTC(2026, 2, 20 - index, 9)).toISOString(),
  })),
);
