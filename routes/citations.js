/**
 * Citation generator – DOI or metadata → APA, MLA, Chicago, Harvard.
 * POST /api/citations/format – body: { doi?: string, title?: string, authors?: string[], year?: number, venue?: string, url?: string }
 * Returns { success, data: { apa, mla, chicago, harvard, ... } }
 */

const express = require('express');
const router = express.Router();
const fetchFn = (...args) => {
  if (typeof globalThis.fetch !== 'function') {
    throw new Error('Fetch API is not available in this runtime');
  }
  return globalThis.fetch(...args);
};

function formatAuthorsApa(authors) {
  if (!Array.isArray(authors) || authors.length === 0) return '';
  const list = authors.map((a) => (typeof a === 'string' ? a.trim() : ''));
  if (list.length <= 7) {
    return list.map((a, i) => (i < list.length - 1 ? `${a}, ` : `& ${a}`)).join('');
  }
  return list.slice(0, 7).join(', ') + ' ...';
}

function apaFormat(meta) {
  const authors = formatAuthorsApa(meta.authors || []);
  const year = meta.year ? ` (${meta.year}).` : '.';
  const title = meta.title ? ` ${meta.title}.` : '';
  const venue = meta.venue ? ` ${meta.venue}.` : '';
  const url = meta.url ? ` ${meta.url}` : '';
  return `${authors}${year}${title}${venue}${url}`.trim() || 'Incomplete citation.';
}

function mlaFormat(meta) {
  const authors = (meta.authors || []).slice(0, 2).join(', ');
  const more = (meta.authors || []).length > 2 ? ' et al.' : '';
  const title = meta.title ? `"${meta.title}." ` : '';
  const venue = meta.venue ? `${meta.venue}, ` : '';
  const year = meta.year ? `${meta.year}.` : '';
  const url = meta.url ? ` ${meta.url}.` : '';
  return `${authors}${more} ${title}${venue}${year}${url}`.trim() || 'Incomplete citation.';
}

function chicagoFormat(meta) {
  const authors = (meta.authors || []).join(', ');
  const year = meta.year ? ` ${meta.year}.` : '.';
  const title = meta.title ? ` "${meta.title}."` : '';
  const venue = meta.venue ? ` ${meta.venue}.` : '';
  const url = meta.url ? ` ${meta.url}.` : '';
  return `${authors}.${year}${title}${venue}${url}`.trim() || 'Incomplete citation.';
}

function harvardFormat(meta) {
  const authors = (meta.authors || []).join(', ');
  const year = meta.year ? ` (${meta.year})` : '';
  const title = meta.title ? ` ${meta.title}.` : '';
  const venue = meta.venue ? ` ${meta.venue}.` : '';
  const url = meta.url ? ` Available at: ${meta.url}` : '';
  return `${authors}${year}${title}${venue}${url}`.trim() || 'Incomplete citation.';
}

router.post('/format', async (req, res) => {
  try {
    const { doi, title, authors, year, venue, url } = req.body || {};
    let meta = {
      title: title ? String(title).trim() : '',
      authors: Array.isArray(authors) ? authors.map((a) => String(a).trim()) : [],
      year: year !== null && year !== undefined ? parseInt(year, 10) : null,
      venue: venue ? String(venue).trim() : '',
      url: url ? String(url).trim() : '',
    };

    if (doi && String(doi).trim()) {
      const cleanDoi = String(doi).trim().replace(/^https?:\/\/doi\.org\//i, '');
      const crossRefRes = await fetchFn(
        `https://api.crossref.org/works/${encodeURIComponent(cleanDoi)}`
      );
      if (crossRefRes.ok) {
        const cr = await crossRefRes.json();
        const item = cr.message || {};
        meta = {
          title: item.title ? item.title[0] : meta.title,
          authors: (item.author || []).map((a) => (a.given ? `${a.given} ` : '') + (a.family || '')).filter(Boolean),
          year: item.published ? parseInt((item.published['date-parts'] || [])[0][0], 10) : meta.year,
          venue: item['container-title'] ? item['container-title'][0] : meta.venue,
          url: item.URL || meta.url || `https://doi.org/${cleanDoi}`,
        };
      }
    }

    const apa = apaFormat(meta);
    const mla = mlaFormat(meta);
    const chicago = chicagoFormat(meta);
    const harvard = harvardFormat(meta);

    return res.json({
      success: true,
      data: {
        apa,
        mla,
        chicago,
        harvard,
        ...meta,
      },
    });
  } catch (err) {
    console.error('Citations format error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to format citations',
    });
  }
});

module.exports = router;
