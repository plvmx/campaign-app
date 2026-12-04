/**
 * Campaign category codes that represent a training session. Deliberately a
 * hardcoded allowlist rather than reading from the DB-driven
 * `campaign_categories` table (see /admin/campaign-categories): "is this
 * category a training" is a property of the code itself, not something an
 * admin currently has a way to flag per-category in that table. If a new
 * training-style category is introduced later, it needs adding here too —
 * consider adding an `is_training` boolean column to `campaign_categories`
 * instead if this list grows past BOTJ/TLT.
 */
export const TRAINING_CATEGORIES = ['BOTJ', 'TLT'] as const;
export type TrainingCategory = (typeof TRAINING_CATEGORIES)[number];

export function isTrainingCategory(category: string | null | undefined): boolean {
  return !!category && (TRAINING_CATEGORIES as readonly string[]).includes(category);
}
