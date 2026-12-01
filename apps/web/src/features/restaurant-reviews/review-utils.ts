import {
  RestaurantReviewInputSchema,
  type RestaurantReviewResult,
} from "@flowpilot/shared";

export interface ParsedRestaurantReview {
  readonly id: string;
  readonly lineNumber: number;
  readonly text: string;
  readonly rating?: number;
}

export function parseRestaurantReviews(
  input: string,
  idPrefix: string,
): ParsedRestaurantReview[] {
  const rows: ParsedRestaurantReview[] = [];
  for (const [index, rawLine] of input.split(/\r?\n/).entries()) {
    if (!rawLine.trim()) continue;
    let text = rawLine;
    let rating: number | undefined;
    const leadingRating = rawLine.match(/^([1-5])\s*,\s*(.+)$/);
    const trailingRating = rawLine.match(/^(.+),\s*([1-5])\s*$/);
    if (leadingRating) {
      rating = Number(leadingRating[1]);
      text = leadingRating[2]!.trim();
    } else if (trailingRating) {
      text = trailingRating[1]!.trim();
      rating = Number(trailingRating[2]);
    }
    if (rows.length >= 100) {
      throw new Error("You can analyze at most 100 reviews at a time.");
    }
    const review = {
      id: `${idPrefix}-${rows.length + 1}`,
      lineNumber: index + 1,
      text,
      ...(rating === undefined ? {} : { rating }),
    };
    const parsed = RestaurantReviewInputSchema.safeParse(review);
    if (!parsed.success) {
      throw new Error(`Line ${index + 1} must contain 1–1,000 characters.`);
    }
    rows.push(review);
  }
  if (rows.length === 0) throw new Error("Enter at least one review.");
  return rows;
}

function csvCell(value: string | number): string {
  let safe = String(value);
  if (["=", "+", "-", "@"].includes(safe.trimStart().charAt(0))) {
    safe = `'${safe}`;
  }
  return `"${safe.replace(/"/g, '""')}"`;
}

export function restaurantReviewsCsv(
  results: readonly RestaurantReviewResult[],
): string {
  const rows = [
    [
      "line",
      "review",
      "rating",
      "sentiment",
      "category",
      "severity",
      "reason",
      "status",
    ],
    ...results.map((result) => [
      result.lineNumber,
      result.text,
      result.rating ?? "",
      result.sentiment ?? "",
      result.category ?? "",
      result.severity ?? "",
      result.reason ?? "",
      result.status,
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadRestaurantReviewsCsv(
  results: readonly RestaurantReviewResult[],
): void {
  const url = URL.createObjectURL(
    new Blob([restaurantReviewsCsv(results)], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "restaurant-review-analysis.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}
