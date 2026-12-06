const artwork = {
  plants:'plants', rations:'supplies', wood:'supplies', stone:'supplies',
  knowledge:'supplies', traveler:'traveler', wildlife:'wildlife', empty:'landscape'
};
const locations = {
  forest:'Forêt', pine:'Forêt de pins', rainforest:'Forêt tropicale', scrub:'Broussailles',
  enchanted:'Forêt enchantée', rock:'Terrain rocheux', highland:'Hautes terres',
  snowrock:'Roches enneigées', grass:'Plaine', drygrass:'Plaine sèche', tundra:'Toundra',
  marsh:'Marais', desert:'Désert', water:'Eaux libres'
};
const loot = {
  food:['🍎','nourriture'], wood:['🪵','bois'], stone:['🪨','pierre'], knowledge:['📚','savoir']
};

export function renderExpeditionReport(event) {
  const report = event.details;
  const card = document.createElement('article');
  card.className = 'expedition-report';
  card.tabIndex = -1;

  const image = document.createElement('img');
  const scene = Object.hasOwn(artwork, report.kind) ? artwork[report.kind] : 'landscape';
  image.src = new URL('./art/expeditions/' + scene + '.webp', import.meta.url).href;
  image.alt = '';
  image.width = 680;
  image.height = 450;
  image.loading = 'lazy';

  const content = document.createElement('div');
  content.className = 'expedition-report-body';
  const meta = document.createElement('p');
  meta.className = 'expedition-report-meta';
  const biome = Object.hasOwn(locations, report.biome) ? locations[report.biome] + ' · ' : '';
  meta.textContent = 'Jour ' + event.created_day + ' · ' + biome + 'X ' + report.x + ', Y ' + report.y;
  const title = document.createElement('h3');
  title.textContent = report.title;
  const guide = document.createElement('p');
  guide.className = 'expedition-report-guide';
  guide.textContent = '🧭 ' + report.guide;
  const story = document.createElement('p');
  story.textContent = report.story;

  const result = document.createElement('div');
  result.className = 'expedition-report-result';
  const resource = Object.hasOwn(loot, report.resource) ? loot[report.resource] : null;
  if (resource) {
    const [icon, label] = resource;
    if (report.stored === report.found) result.textContent = icon + ' +' + report.stored + ' ' + label + ' en réserve';
    else {
      result.textContent = icon + ' Trouvé : ' + report.found + ' · Stocké : ' + report.stored + ' (' + label + ')';
      const capacity = document.createElement('small');
      capacity.textContent = 'Place insuffisante pour stocker le reste.';
      result.append(capacity);
    }
  } else if (report.kind === 'traveler' || report.kind === 'wildlife') {
    result.textContent = 'Rencontre · ' + report.encounter;
  } else {
    result.textContent = 'Aucun butin rapporté';
  }

  content.append(meta,title,guide,story,result);
  card.append(image,content);
  return card;
}
