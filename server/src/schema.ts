import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One run of the workshop: the source the user brought in, plus the model's
// reading of it. Concepts hang off a generation; variants point at a parent.
export const generations = sqliteTable("generations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceTitle: text("source_title").notNull(),
  sourceType: text("source_type").notNull(),
  audience: text("audience").notNull(),
  language: text("language").notNull(),
  // What the user actually gave us (pasted text / URL / file description),
  // capped server-side. Kept so variants can be regenerated in context.
  sourceInput: text("source_input").notNull(),
  sourceUrl: text("source_url"),
  // How much of the source we could actually read: full text, fetched page,
  // or title/description only. Shown honestly in the UI.
  basis: text("basis", { enum: ["text", "fetched", "description"] }).notNull(),
  reading: text("reading").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const concepts = sqliteTable("concepts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  generationId: integer("generation_id").notNull(),
  parentId: integer("parent_id"),
  variantNote: text("variant_note"),
  title: text("title").notNull(),
  format: text("format").notNull(),
  durationMin: integer("duration_min").notNull(),
  durationReason: text("duration_reason").notNull(),
  audienceFit: text("audience_fit").notNull(),
  hook: text("hook").notNull(),
  // Six-dimension summary as JSON: {format, hosts, voice, tone, music, speed}
  dimensions: text("dimensions").notNull(),
  prompt: text("prompt").notNull(),
  isFavorite: integer("is_favorite").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
