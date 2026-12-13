/** How a proposed change reads: "Allergies 1" and "Sulfa, Penicillin". */
export const show = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "empty";
  if (Array.isArray(value))
    return value.length
      ? value
          .map((v) =>
            typeof v === "object" && v
              ? ((v as { name?: string }).name ?? "item")
              : String(v),
          )
          .join(", ")
      : "none";
  if (typeof value === "object")
    return (
      Object.values(value as object)
        .filter(Boolean)
        .join(", ") || "empty"
    );
  return String(value);
};

export const where = (path: string) =>
  path
    .replace(/\[(\d+)\]/g, (_, i: string) => ` ${Number(i) + 1}`)
    .replace(/[._]/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
