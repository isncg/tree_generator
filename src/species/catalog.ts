import ginkgo from '../../species/ginkgo-biloba.json';
import redwood from '../../species/metasequoia-glyptostroboides.json';
import camphor from '../../species/cinnamomum-camphora.json';
import willow from '../../species/salix-babylonica.json';
import birch from '../../species/betula-platyphylla.json';
import maple from '../../species/acer-palmatum.json';
import osmanthus from '../../species/osmanthus-fragrans.json';
import peach from '../../species/prunus-persica.json';
import cedar from '../../species/cedrus-deodara.json';

// The public ID union and the viewer's stable menu order come from this one catalog.
export const catalog = {
  'ginkgo-biloba': ginkgo,
  'metasequoia-glyptostroboides': redwood,
  'cinnamomum-camphora': camphor,
  'salix-babylonica': willow,
  'betula-platyphylla': birch,
  'acer-palmatum': maple,
  'osmanthus-fragrans': osmanthus,
  'prunus-persica': peach,
  'cedrus-deodara': cedar,
};

export type SpeciesId = keyof typeof catalog;
