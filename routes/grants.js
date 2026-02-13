const express = require('express');
const grantsScraper = require('../services/grantsScraper');
const router = express.Router();

/**
 * @swagger
 * /api/grants:
 *   get:
 *     summary: Get scraped grant listings (ICSSR, ICMR, DST, ANRF, SBT) and last updated time
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: List of grants and lastUpdated ISO timestamp
 */
router.get('/', async (req, res) => {
  try {
    const { grants, lastUpdated } = grantsScraper.getCached();

    const data = grants.map((g) => ({
      id: g.id,
      source: g.source,
      title: g.title,
      url: g.url,
      description: g.description || null,
      deadline: g.deadline || null,
    }));

    return res.json({
      status: 'success',
      data,
      lastUpdated: lastUpdated || null,
    });
  } catch (err) {
    console.error('Grants API error:', err);
    return res.status(500).json({
      status: 'error',
      error: 'Failed to load grants',
    });
  }
});

/** Trigger scrape and return updated list. Rate-limited in production. */
/**
 * @swagger
 * /api/grants/refresh:
 *   post:
 *     summary: Refresh grants cache and return latest scraped grants
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: Grants refreshed successfully
 *       500:
 *         description: Failed to refresh grants
 */
router.post('/refresh', async (req, res) => {
  try {
    const { grants, lastUpdated } = await grantsScraper.runScrape();
    const data = grants.map((g) => ({
      id: g.id,
      source: g.source,
      title: g.title,
      url: g.url,
      description: g.description || null,
      deadline: g.deadline || null,
    }));
    return res.json({ status: 'success', data, lastUpdated });
  } catch (err) {
    console.error('Grants refresh error:', err);
    return res.status(500).json({ status: 'error', error: 'Failed to refresh grants' });
  }
});

module.exports = router;
