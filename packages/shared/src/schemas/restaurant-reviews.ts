import { z } from "zod";

export const RestaurantReviewInputSchema = z
  .object({
    id: z.string().min(1).max(80),
    lineNumber: z.number().int().positive(),
    text: z.string().min(1).max(1000),
    rating: z.number().int().min(1).max(5).optional(),
  })
  .strict();

export const RestaurantReviewBatchRequestSchema = z
  .object({
    reviews: z.array(RestaurantReviewInputSchema).min(1).max(15),
  })
  .strict()
  .superRefine(({ reviews }, context) => {
    const ids = new Set<string>();
    for (const [index, review] of reviews.entries()) {
      if (ids.has(review.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reviews", index, "id"],
          message: "Review IDs must be unique.",
        });
      }
      ids.add(review.id);
    }
  });

export const RestaurantReviewClassificationSchema = z
  .object({
    id: z.string().min(1).max(80),
    sentiment: z.enum(["bad", "mixed", "good"]),
    category: z.enum(["food", "service", "cleanliness", "price", "delay", "other"]),
    severity: z.number().int().min(1).max(5),
    reason: z.string().trim().min(1).max(120),
  })
  .strict();

export const RestaurantReviewAiOutputSchema = z
  .object({ reviews: z.array(RestaurantReviewClassificationSchema).max(15) })
  .strict();

export const RestaurantReviewResultSchema = z
  .object({
    id: z.string().min(1).max(80),
    lineNumber: z.number().int().positive(),
    text: z.string().min(1).max(1000),
    rating: z.number().int().min(1).max(5).optional(),
    status: z.enum(["complete", "needs_review"]),
    sentiment: z.enum(["bad", "mixed", "good"]).nullable(),
    category: z
      .enum(["food", "service", "cleanliness", "price", "delay", "other"])
      .nullable(),
    severity: z.number().int().min(1).max(5).nullable(),
    reason: z.string().max(120).nullable(),
    ratingConflict: z.boolean(),
  })
  .strict();

export const RestaurantReviewBatchResponseSchema = z
  .object({ results: z.array(RestaurantReviewResultSchema).max(15) })
  .strict();

export type RestaurantReviewInput = z.infer<typeof RestaurantReviewInputSchema>;
export type RestaurantReviewBatchRequest = z.infer<
  typeof RestaurantReviewBatchRequestSchema
>;
export type RestaurantReviewResult = z.infer<typeof RestaurantReviewResultSchema>;
