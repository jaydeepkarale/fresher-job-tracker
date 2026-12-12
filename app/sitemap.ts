import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: 'https://tracker.jaydeepkarale.com/', changeFrequency: 'monthly', priority: 1 }];
}
