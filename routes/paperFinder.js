/**
 * Paper Finder – proxy to Semantic Scholar API for downloadable research papers.
 * GET /api/paper-finder?query=...&year=...&fieldsOfStudy=...
 */

const express = require('express');
const { URLSearchParams } = require('url');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const fetchFn = (...args) => {
  if (typeof globalThis.fetch !== 'function') {
    throw new Error('Fetch API is not available in this runtime');
  }
  return globalThis.fetch(...args);
};

const SEMANTIC_SCHOLAR_BASE = 'https://api.semanticscholar.org/graph/v1';
const FIELDS = 'title,url,abstract,year,authors,openAccessPdf,citationCount,venue';

/**
 * GET /api/paper-finder
 * query (required): search topic/keywords
 * year (optional): e.g. 2019 or 2016-2020
 * fieldsOfStudy (optional): comma-separated, e.g. Computer Science,Medicine
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { query, year, fieldsOfStudy } = req.query;
    if (!query || !String(query).trim()) {
      return res.status(400).json({
        success: false,
        error: 'query is required',
      });
    }

    const headers = {};
    if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
      headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY;
    }

    const buildParams = (includeField) => {
      const p = new URLSearchParams({
        query: String(query).trim(),
        limit: '50',
        fields: FIELDS,
      });
      if (year && String(year).trim()) p.set('year', String(year).trim());
      if (includeField && fieldsOfStudy && String(fieldsOfStudy).trim()) {
        p.set('fieldsOfStudy', String(fieldsOfStudy).trim());
      }
      return p;
    };

    let url = `${SEMANTIC_SCHOLAR_BASE}/paper/search?${buildParams(true).toString()}`;
    let fetchRes = await fetchFn(url, { headers });
    if (!fetchRes.ok) {
      const text = await fetchRes.text();
      console.error('Semantic Scholar API error:', fetchRes.status, text);
      return res.status(502).json({
        success: false,
        error: 'Paper search failed. Please try again.',
      });
    }

    let data = await fetchRes.json();
    let papers = data.data || [];
    if (papers.length === 0 && fieldsOfStudy && String(fieldsOfStudy).trim()) {
      url = `${SEMANTIC_SCHOLAR_BASE}/paper/search?${buildParams(false).toString()}`;
      fetchRes = await fetchFn(url, { headers });
      if (fetchRes.ok) {
        data = await fetchRes.json();
        papers = data.data || [];
      }
    }

    if (papers.length === 0) {
      return res.json({
        success: true,
        data: { recommendations: [], totalWithPdf: 0, totalFound: 0 },
      });
    }

    const withPdf = papers.filter((p) => p.openAccessPdf && p.openAccessPdf.url);
    const sortedByCitations = [...papers].sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0));
    const withPdfSorted = [...withPdf].sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0));

    const seen = new Set();
    const top3 = [];
    for (const p of withPdfSorted) {
      if (top3.length >= 3) break;
      if (!seen.has(p.paperId)) {
        seen.add(p.paperId);
        top3.push(p);
      }
    }
    for (const p of sortedByCitations) {
      if (top3.length >= 3) break;
      if (!seen.has(p.paperId)) {
        seen.add(p.paperId);
        top3.push(p);
      }
    }

    const recommendations = top3.map((p) => ({
      paperId: p.paperId,
      title: p.title,
      url: p.url,
      abstract: p.abstract,
      year: p.year,
      venue: p.venue,
      authors: (p.authors || []).map((a) => a.name).join(', '),
      citationCount: p.citationCount,
      pdfUrl: p.openAccessPdf?.url || null,
    }));

    return res.json({
      success: true,
      data: {
        recommendations,
        totalWithPdf: withPdf.length,
        totalFound: papers.length,
      },
    });
  } catch (err) {
    console.error('Paper finder error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Paper search failed',
    });
  }
});

const FIELDS_RELATED = 'title,url,abstract,year,authors,openAccessPdf,citationCount,venue';

/**
 * GET /api/paper-finder/related?paperId=...
 * Returns related/recommended papers for a given Semantic Scholar paper ID.
 */
router.get('/related', authenticateToken, async (req, res) => {
  try {
    const { paperId } = req.query;
    if (!paperId || !String(paperId).trim()) {
      return res.status(400).json({ success: false, error: 'paperId is required' });
    }

    const headers = {};
    if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
      headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY;
    }

    const url = `https://api.semanticscholar.org/recommendations/v1/papers/forpaper/${encodeURIComponent(String(paperId).trim())}?limit=10&fields=${FIELDS_RELATED}`;
    const fetchRes = await fetchFn(url, { headers });

    if (!fetchRes.ok) {
      const text = await fetchRes.text();
      console.error('Semantic Scholar related papers error:', fetchRes.status, text);
      return res.status(502).json({
        success: false,
        error: 'Could not fetch related papers.',
      });
    }

    const data = await fetchRes.json();
    const recommended = (data.recommendedPapers || data || []).slice(0, 10).map((p) => ({
      paperId: p.paperId,
      title: p.title,
      url: p.url,
      abstract: p.abstract,
      year: p.year,
      venue: p.venue,
      authors: (p.authors || []).map((a) => a.name).join(', '),
      citationCount: p.citationCount,
      pdfUrl: p.openAccessPdf?.url || null,
    }));

    return res.json({
      success: true,
      data: { related: recommended },
    });
  } catch (err) {
    console.error('Related papers error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to fetch related papers',
    });
  }
});

module.exports = router;
