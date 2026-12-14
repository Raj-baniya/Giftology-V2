import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq: 'daily' | 'weekly';
  priority: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().split('T')[0];
}

function renderSitemapXml(entries: ReadonlyArray<SitemapEntry>): string {
  const urlsXml = entries
    .map((entry) => {
      const lines = [
        '  <url>',
        `    <loc>${escapeXml(entry.loc)}</loc>`,
      ];
      if (entry.lastmod) {
        lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      }
      lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      lines.push(`    <priority>${entry.priority}</priority>`);
      lines.push('  </url>');
      return lines.join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urlsXml,
    '</urlset>',
  ].join('\n');
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });
  }

  const rawSiteUrl =
    Deno.env.get('PUBLIC_SITE_URL') ??
    Deno.env.get('SITE_URL') ??
    'https://giftology.store';
  const siteUrl = rawSiteUrl.trim().replace(/\/+$/, '') || 'https://giftology.store';

  try {
    const supabaseAdmin = createSupabaseAdmin();

    const [collectionsRes, productsRes] = await Promise.all([
      supabaseAdmin
        .from('collections')
        .select('slug, updated_at')
        .eq('is_active', true)
        .order('updated_at', { ascending: false }),
      supabaseAdmin
        .from('products')
        .select('slug, updated_at')
        .eq('status', 'active')
        .order('updated_at', { ascending: false }),
    ]);

    if (collectionsRes.error) {
      throw new Error(`Collections query failed: ${collectionsRes.error.message}`);
    }
    if (productsRes.error) {
      throw new Error(`Products query failed: ${productsRes.error.message}`);
    }

    const entries: SitemapEntry[] = [
      { loc: `${siteUrl}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${siteUrl}/shop`, changefreq: 'daily', priority: '0.9' },
      { loc: `${siteUrl}/gift-finder`, changefreq: 'weekly', priority: '0.8' },
      { loc: `${siteUrl}/hampers/build`, changefreq: 'weekly', priority: '0.8' },
    ];

    for (const row of collectionsRes.data ?? []) {
      const slug = typeof row.slug === 'string' ? row.slug.trim() : '';
      if (!slug) continue;
      entries.push({
        loc: `${siteUrl}/collections/${encodeURIComponent(slug)}`,
        lastmod: toIsoDate(row.updated_at),
        changefreq: 'weekly',
        priority: '0.8',
      });
    }

    for (const row of productsRes.data ?? []) {
      const slug = typeof row.slug === 'string' ? row.slug.trim() : '';
      if (!slug) continue;
      entries.push({
        loc: `${siteUrl}/products/${encodeURIComponent(slug)}`,
        lastmod: toIsoDate(row.updated_at),
        changefreq: 'daily',
        priority: '0.9',
      });
    }

    const xml = renderSitemapXml(entries);

    return new Response(req.method === 'HEAD' ? null : xml, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=900',
      },
    });
  } catch (err) {
    console.error('sitemap-xml error:', err);
    return new Response('Unable to generate sitemap', {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });
  }
});
