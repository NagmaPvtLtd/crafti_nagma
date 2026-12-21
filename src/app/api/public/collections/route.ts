import { NextRequest, NextResponse } from "next/server";

import { loadCollectionsCatalogue } from "../../../../utils/Product/collectionsCatalogue.util";

/**
 * Returns the public storefront catalogue: featured picks, the category tree and every active product, optionally scoped, searched and price-filtered.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. Delegates to `loadCollectionsCatalogue()`, which
 *              reads every active product (one with at least one active, complete variant) with
 *              its display variant's commercial data — the featured variant first, otherwise the
 *              oldest active variant — for the displayed price, compare-at price and cover photo,
 *              plus its active-variant total stock (variants with `hide_stock = 1` or a stock-sync
 *              link are left out) and its combined approved-review count and average. `?category=`
 *              / `?subcategory=` narrow the scope (a missing, empty or `all` segment means no
 *              scoping; subcategory takes precedence), `?search=` (or `?q=`) matches name, slug,
 *              code, brief description, base-product tags and variant-specific tags with a strict
 *              relevance ranking, and `?minPrice=` / `?maxPrice=` keep a product when any of its
 *              active variant prices lands inside the range. Each product `href` is the storefront
 *              path for the display variant — `/collections/<root>/<sub>/<product-slug>/<variant-sku>`
 *              — with missing category segments written as `all`; each root category carries a
 *              thumbnail from one of its products. Read-only: no writes, no transaction. The raw
 *              catalogue rows behind the loader are cached in Redis (24-hour TTL, deleted by
 *              product/category/tag/media/review writes); scope, search and price filtering run
 *              in memory per request.
 *
 * @param {NextRequest} req - The incoming HTTP request
 *
 * @query {string} [category] - Root category slug (lowercased); `all` or empty means no scoping
 * @query {string} [subcategory] - Subcategory slug (lowercased); takes precedence over `category`
 * @query {string} [search] - Search term (trimmed, max 120 chars); matched against names, slugs, codes, descriptions and tags
 * @query {string} [q] - Alias for `search`, used when `search` is absent
 * @query {number} [minPrice] - Lowest variant price a product may have, inclusive (ignored when not a positive finite number)
 * @query {number} [maxPrice] - Highest variant price a product may have, inclusive (ignored when not a positive finite number)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - featured: up to 8 featured products (empty when a scope is applied)
 *   - categories: the root category tree, each with `id`, `name`, `slug`, `productCount`,
 *     `totalProductCount`, `thumbnailUrl`, `subcategories` (`id`, `name`, `slug`,
 *     `productCount`, `href`) and `href`
 *   - products: the scoped / searched / price-filtered list, each with `id`, `code`, `name`,
 *     `slug`, `briefDescription`, `isFeatured`, `imageUrl`, `imageUrls` (every photo of the
 *     display variant, used by the hover gallery), `priceFrom`, `priceTo`, `compareAtPrice`,
 *     `totalStock`, `reviews { average, count }`, `category`, `subcategory` and `href`
 *   - totalProducts: number of active products before scoping, search or price filters
 *   - priceRange: `{ min, max }` bounds of active variant prices across the whole catalogue
 *   - filterRange: `{ min, max }` lowest variant price and highest variant price among the
 *     matched products (each product's `priceFrom` … `priceTo`) BEFORE `minPrice` / `maxPrice`,
 *     so a slider keeps a stable range while it narrows the results; `null` when nothing matched
 *   - query: the search term that was served, or `null`
 *   - scope: `{ type, name, slug, found }` for a scoped request, otherwise `null`
 *
 * @throws {500} "Could not load the collections" - a database query failed while loading the catalogue
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Read `category`, `subcategory`, `search` (falling back to `q`), `minPrice` and `maxPrice` from `req.nextUrl.searchParams`
 *   3. Call `loadCollectionsCatalogue` with those values; it trims and lowercases the slugs, trims `search` to 120 chars and keeps only positive finite prices
 *   4. Take a connection and select every active product with the featured/first complete active variant's price and compare-at price, the total stock of active variants whose stock is not hidden or synced, the cover photo and the approved review count/average
 *   5. Select categories with their active product counts, root totals and a thumbnail, the product-category links with parent names, and the catalogue-wide active variant price bounds
 *   6. Select the complete active display variants with their prices and every variant photo
 *   7. Group the links by product (preferring a subcategory link, falling back to a root link), map each product's display variant, its `priceFrom`/`priceTo` range, its photos (display variant first, then product photos, then the cover) and build `href` with `buildProductHref(product slug, category, subcategory, display variant SKU)`
 *   8. When searching, load the matching tag names per product from the base-product and variant tag mappings
 *   9. Apply the scope: subcategory match first, otherwise root category match, building `scope` with its `found` flag
 *   10. When searching, score each product (exact name 100, name prefix 80, name contains 60, exact tag 50, tag contains 40, slug/code 30, description 20), drop zero scores and sort by score
 *   11. Measure the matched variant-price bounds (`filterRange`), then keep every product whose variant-price range overlaps `minPrice` / `maxPrice`
 *   12. Build the root category tree with `productCount`, `totalProductCount`, `thumbnailUrl` and subcategory hrefs
 *   13. Return 200 response with `ok`, `featured`, `categories`, `products`, `totalProducts`, `priceRange`, `filterRange`, `query` and `scope`
 *   14. Release the connection in `finally`; on any failure log the error and return 500 `"Could not load the collections"`
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;

  try {
    const payload = await loadCollectionsCatalogue({
      category: searchParams.get("category") ?? undefined,
      subcategory: searchParams.get("subcategory") ?? undefined,
      search: searchParams.get("search") ?? searchParams.get("q") ?? undefined,
      minPrice: Number(searchParams.get("minPrice") ?? ""),
      maxPrice: Number(searchParams.get("maxPrice") ?? ""),
    });

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[PUBLIC - COLLECTIONS - GET]", err);
    return NextResponse.json(
      { error: "Could not load the collections" },
      { status: 500 },
    );
  }
}
