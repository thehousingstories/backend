import { Router } from 'express';
import Property from '../models/Property.js';

const router = Router();
const SITE_URL = (process.env.SITE_URL || 'https://thehousingstories.in').replace(/\/$/, '');

function xmlEscape(value = '') {
  return String(value).replace(/[<>&'\"]/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  })[char]);
}

router.get('/sitemap.xml', async (_req, res, next) => {
  try {
    const properties = await Property.find({
      isPublished: true,
      status: 'Available',
    }).select('slug updatedAt').sort({ updatedAt: -1 }).lean();

    const staticUrls = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/properties', changefreq: 'hourly', priority: '0.9' },
      { path: '/privacy', changefreq: 'yearly', priority: '0.2' },
      { path: '/terms', changefreq: 'yearly', priority: '0.2' },
      { path: '/refund-policy', changefreq: 'yearly', priority: '0.2' },
    ];

    const urls = staticUrls.map((item) => `
  <url>
    <loc>${xmlEscape(`${SITE_URL}${item.path}`)}</loc>
    <changefreq>${item.changefreq}</changefreq>
    <priority>${item.priority}</priority>
  </url>`);

    for (const property of properties) {
      const lastmod = property.updatedAt ? new Date(property.updatedAt).toISOString() : '';
      urls.push(`
  <url>
    <loc>${xmlEscape(`${SITE_URL}/property/${encodeURIComponent(property.slug || property._id)}`)}</loc>${lastmod ? `
    <lastmod>${lastmod}</lastmod>` : ''}
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`);
    }

    res.status(200).type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}
</urlset>`);
  } catch (error) { next(error); }
});

export default router;
