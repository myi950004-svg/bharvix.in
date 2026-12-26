export interface PortalDocument {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  tags: string[];
}

export const PORTAL_CORPUS: PortalDocument[] = [
  {
    id: 'bharvix-master',
    title: 'BHARVIX Digital Portal',
    category: 'Official Platform',
    description:
      'Central master portal uniting BHARVIX digital platforms, technology services, websites, and online solutions.',
    url: 'https://bharvix.in/',
    tags: ['portal', 'digital', 'innovation', 'flagship'],
  },
  {
    id: 'service-digital-solutions',
    title: 'Digital Solutions & Assistance',
    category: 'Digital',
    description:
      'Digital assistance, e-governance workflows, smart online forms, and cloud-connected solutions tailored for modern online needs.',
    url: '#platform',
    tags: ['assistance', 'online', 'services', 'automation'],
  },
  {
    id: 'service-technology',
    title: 'Technology & Smart Tools',
    category: 'Technology',
    description:
      'Exploring modern web architecture, AI chatbots, semantic search embeddings, interactive 3D scenes, and digital tooling.',
    url: '#platform',
    tags: ['ai', '3d', 'tools', 'engineering'],
  },
  {
    id: 'service-web-solutions',
    title: 'Modern Website Solutions',
    category: 'Web',
    description:
      'Responsive, accessible website experiences designed for individuals, startups, portfolios, and growing businesses.',
    url: '#websites',
    tags: ['websites', 'design', 'responsive', 'seo'],
  },
  {
    id: 'service-online-connectivity',
    title: 'Online Connectivity Hub',
    category: 'Connect',
    description:
      'Connecting people with verified online resources, citizen portals, documentation, and real-time web knowledge.',
    url: '#ai-suite',
    tags: ['connect', 'resources', 'search', 'information'],
  },
  {
    id: 'contact-whatsapp',
    title: 'BHARVIX Direct WhatsApp Support',
    category: 'Contact',
    description:
      'Reach BHARVIX directly on WhatsApp or SMS at +91 94551 12247 for quick enquiries, collaboration, and website support.',
    url: 'https://wa.me/919455112247',
    tags: ['whatsapp', 'sms', 'support', 'phone'],
  },
  {
    id: 'contact-email',
    title: 'BHARVIX Official Email Enquiry',
    category: 'Contact',
    description:
      'Email BHARVIX at up.csc.com@gmail.com for business proposals, digital project requests, and technical questions.',
    url: 'mailto:up.csc.com@gmail.com',
    tags: ['email', 'enquiry', 'business', 'proposals'],
  },
  {
    id: 'contact-instagram',
    title: 'BHARVIX Instagram Community',
    category: 'Social',
    description:
      'Follow @ia.mmanish on Instagram for updates, launches, behind-the-scenes technology, and digital tips.',
    url: 'https://instagram.com/ia.mmanish',
    tags: ['instagram', 'social', 'updates', 'community'],
  },
  {
    id: 'legal-advocate',
    title: 'Legal Guidance & Advocate Desk',
    category: 'Legal',
    description:
      'Need legal guidance, cyber compliance, documentation review, or legal enquiries? Connect directly with our Advocate on WhatsApp (+91 91184 66900).',
    url: 'https://wa.me/919118466900',
    tags: ['legal', 'advocate', 'guidance', 'law', 'consultation'],
  },
  {
    id: 'studio-svg-layers',
    title: 'Editable Layered SVG Studio',
    category: 'Creative Tool',
    description:
      'Generate, sanitize, toggle, reorder, edit text, restyle colors, and export layered vector SVG graphics inside BHARVIX.',
    url: '#ai-suite',
    tags: ['svg', 'vector', 'layers', 'design', 'graphics'],
  },
  {
    id: 'studio-3d-nexus',
    title: 'BHARVIX 3D Digital Nexus',
    category: '3D Experience',
    description:
      'Interactive Three.js studio sculpture with orbital rings, PBR brushed metals, dynamic lighting presets, and cinema mode.',
    url: '#nexus-3d',
    tags: ['3d', 'threejs', 'webgl', 'interactive', 'sculpture'],
  },
];
