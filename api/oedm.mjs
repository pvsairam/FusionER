/**
 * Lightweight Vercel Serverless Function to fetch and parse an official Oracle 26D OEDM
 * documentation page on demand (avoids browser CORS while enforcing a strict URL allowlist).
 *
 * Route: GET /api/oedm?url=https://docs.oracle.com/en/cloud/saas/...
 */

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function parseOedmPage(html) {
  const foreignKeys = [];
  const primaryKeyColumns = [];
  let viewSql = null;

  // 1. Extract Foreign Keys table
  const fkTableMatch = html.match(
    /<table[^>]*summary="Foreign Keys"[^>]*>([\s\S]*?)<\/table>/i
  );
  if (fkTableMatch) {
    const tbodyMatch = fkTableMatch[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const body = tbodyMatch ? tbodyMatch[1] : fkTableMatch[1];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let r;
    while ((r = rowRe.exec(body)) !== null) {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
        stripTags(c[1])
      );
      if (cells.length >= 3) {
        const sourceTable = cells[0].toUpperCase().trim();
        const targetTable = cells[1].toUpperCase().trim();
        const rawCols = cells[2]
          .split(/[,\s]+/)
          .map((s) => s.toUpperCase().trim())
          .filter((s) => /^[A-Z][A-Z0-9_$#]*$/.test(s));

        if (
          /^[A-Z][A-Z0-9_$#]+$/.test(sourceTable) &&
          /^[A-Z][A-Z0-9_$#]+$/.test(targetTable) &&
          rawCols.length > 0
        ) {
          foreignKeys.push({
            sourceTable,
            targetTable,
            sourceColumns: rawCols,
          });
        }
      }
    }
  }

  // 2. Extract Primary Key table
  const pkTableMatch = html.match(
    /<table[^>]*summary="Primary Key"[^>]*>([\s\S]*?)<\/table>/i
  );
  if (pkTableMatch) {
    const tbodyMatch = pkTableMatch[1].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const body = tbodyMatch ? tbodyMatch[1] : pkTableMatch[1];
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      stripTags(c[1])
    );
    if (cells.length >= 2) {
      const cols = cells[1]
        .split(/[,\s]+/)
        .map((s) => s.toUpperCase().trim())
        .filter((s) => /^[A-Z][A-Z0-9_$#]*$/.test(s));
      primaryKeyColumns.push(...cols);
    }
  }

  // 3. Extract View SQL Query
  const querySection = html.match(
    /<h2[^>]*>\s*Query\s*<\/h2>([\s\S]*?)(?:<h2|<\/section>|<\/article>|$)/i
  );
  if (querySection) {
    const tdMatch = querySection[1].match(/<td[^>]*>([\s\S]*?)<\/td>/i);
    const preMatch = querySection[1].match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    const rawSql = tdMatch
      ? decodeEntities(tdMatch[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
      : preMatch
      ? decodeEntities(preMatch[1].replace(/<[^>]+>/g, ""))
      : null;
    if (rawSql && /\bSELECT\b/i.test(rawSql)) {
      viewSql = rawSql.trim();
    }
  }

  return { foreignKeys, primaryKeyColumns, viewSql };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");

  const targetUrl = String(req.query?.url || "").trim();
  if (!targetUrl.startsWith("https://docs.oracle.com/en/cloud/saas/")) {
    return res
      .status(400)
      .json({ error: "Only official docs.oracle.com/en/cloud/saas/ URLs are allowed." });
  }

  try {
    const resp = await fetch(targetUrl, {
      headers: { "User-Agent": "FusionER/1.0 (Oracle Fusion ER Explorer)" },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      return res.status(resp.status).json({ error: `Oracle docs returned HTTP ${resp.status}` });
    }
    const html = await resp.text();
    const parsed = parseOedmPage(html);
    return res.status(200).json(parsed);
  } catch (err) {
    return res
      .status(502)
      .json({ error: err instanceof Error ? err.message : "Failed to fetch Oracle docs" });
  }
}
