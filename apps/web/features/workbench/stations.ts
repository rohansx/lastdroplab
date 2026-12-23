// Shared by the server route and the client workbench, so it must stay free of "use client".
export const stations = ["brief", "test", "results", "discuss"] as const;
export type Station = (typeof stations)[number];
export const label: Record<Station, string> = { brief: "Brief", test: "Test", results: "Results", discuss: "Discuss" };
