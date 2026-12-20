function plainText(value: string) {
  return value.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function clipAtWord(value: string, limit: number) {
  const characters = Array.from(value);
  if (characters.length <= limit) return value;
  const clipped = characters.slice(0, limit - 1).join("");
  const space = clipped.lastIndexOf(" ");
  return (space > limit / 2 ? clipped.slice(0, space) : clipped).trimEnd() + "…";
}

export function productSeo(product: { name: string; model: string; description: string; material: string }) {
  const name = plainText(product.name) || plainText(product.model) || "Sepatu Ballqish";
  const brand = /\bballqish\b/i.test(name) ? "" : " | Ballqish";
  const title = clipAtWord(name, 60 - brand.length) + brand;
  const description = plainText(product.description);
  const material = plainText(product.material);
  const fallback = material ? name + " dari Ballqish, berbahan " + material + "."
    : "Lihat " + name + " dalam katalog sepatu Ballqish.";
  return { title, description: clipAtWord(description || fallback, 160) };
}
