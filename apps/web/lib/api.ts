export type Challenge = {
  id: string;
  title: string;
  category: string;
  brief: string;
  method: string;
  metric: string;
  votes: number;
  voted: boolean;
};
export type Entry = {
  id: number;
  body: string;
  kind: "run" | "comment";
  baseline: number | null;
  variant: number | null;
};
export async function request<T>(
  path = "",
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch("/api/v1/challenges" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok)
    throw Error(
      response.status === 422
        ? "Check your fields. Use positive readings or zero."
        : "Request failed. Check the API and retry.",
    );
  return response.json();
}
