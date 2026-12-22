import { describe, expect, it } from 'vitest';
import { officialProductLinks, parseProductHtml } from '../../../apps/web/src/lib/server/product-pages';

describe('Official public product evidence', () => {
  it('accepts publisher product facts without accepting homepage campaign imagery', () => {
    const schema = '<script type="application/ld+json">{"@type":"Product","name":"Trail shoe","url":"/products/trail","image":"/trail.jpg"}</script>';
    expect(parseProductHtml(schema, 'https://hoka.com/', 'hoka.com')?.products[0]?.title).toBe('Trail shoe');
    expect(parseProductHtml('<h1>Welcome</h1><meta property="og:image" content="https://hoka.com/campaign.jpg">', 'https://hoka.com/', 'hoka.com')).toBeNull();
  });
  it('takes canonical product links only from the official website', () => {
    expect(officialProductLinks('<loc>https://hoka.com/products/trail?x=1&amp;y=2</loc><a href="https://wrong.com/products/trail">Wrong</a><a href="/blogs/story.html">Story</a><a href="/products/trail">Trail</a>', 'https://hoka.com/', 'hoka.com')).toEqual(['https://hoka.com/products/trail']);
  });
  it('uses the product offer URL and excludes products with no identifiable page on a category page', () => {
    const html='<script type="application/ld+json">[{"@type":"Product","name":"Trail shoe","offers":{"url":"/products/trail"},"image":"/trail.jpg"},{"@type":"Product","name":"Unknown source","image":"/unknown.jpg"}]</script>';
    expect(parseProductHtml(html,'https://hoka.com/shop/shoes','hoka.com')?.products.map(item=>item.source)).toEqual(['https://hoka.com/products/trail']);
  });
});
