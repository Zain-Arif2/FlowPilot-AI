import { describe, expect, it } from "vitest";
import {
  parseRestaurantReviews,
  restaurantReviewsCsv,
} from "../src/features/restaurant-reviews/review-utils.js";

describe("restaurant review input and CSV helpers", () => {
  it("parses line numbers and optional leading or trailing star ratings", () => {
    expect(parseRestaurantReviews("5, Great meal.\n\nSlow service, 2", "run")).toEqual([
      { id: "run-1", lineNumber: 1, text: "Great meal.", rating: 5 },
      { id: "run-2", lineNumber: 3, text: "Slow service", rating: 2 },
    ]);
  });

  it("rejects oversized batches and quotes spreadsheet formula values", () => {
    expect(() =>
      parseRestaurantReviews(
        Array.from({ length: 101 }, () => "Okay").join("\n"),
        "run",
      ),
    ).toThrow("at most 100");
    const csv = restaurantReviewsCsv([
      {
        id: "r1",
        lineNumber: 1,
        text: "=1+1",
        status: "complete",
        sentiment: "bad",
        category: "food",
        severity: 4,
        reason: "+formula",
        ratingConflict: false,
      },
    ]);
    expect(csv).toContain('"\'=1+1"');
    expect(csv).toContain('"\'+formula"');
  });
});
