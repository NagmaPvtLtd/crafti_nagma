import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";

/**
 * Every variant must keep at least one photo. The collection card and the
 * product page pick their image from a variant's photos, so a variant with
 * none renders as a product without a picture.
 */
export const LAST_IMAGE_DELETE_ERROR =
  "A variant needs at least 1 image. Upload another image first, then try deleting this one.";

interface ImageCountRow extends RowDataPacket {
  total: number | string;
}

/**
 * Counts every photo a variant currently shows — its own uploads and the
 * copies it linked from sibling variants alike.
 */
export async function countVariantImages(
  conn: PoolConnection,
  variantId: string,
): Promise<number> {
  const [rows] = await conn.query<ImageCountRow[]>(
    `SELECT COUNT(*) AS total
       FROM imagekit_files
      WHERE file_purpose = 'product_variant_image'
        AND entity_type = 'product_variant'
        AND entity_id = ?`,
    [variantId],
  );
  return Number(rows[0]?.total ?? 0);
}
