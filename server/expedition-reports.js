import { createHash } from 'node:crypto';

const finds = [
  {kind:'plants', weight:13, resource:'food', min:2, max:5, title:'Cueillette sauvage',
    stories:['Des herbes tendres poussaient à l’abri du vent. La cueillette a rempli le fond du panier.',
      'Un chemin oublié menait à des plantes comestibles. Quelques poignées ont été enveloppées dans un linge.']},
  {kind:'rations', weight:10, resource:'food', min:3, max:7, title:'Une cache de rations',
    stories:['Un petit paquet de vivres était à l’abri sous une pile de pierres. Son contenu était encore sec.',
      'Un ancien abri gardait un sac de provisions. Les rations intactes ont été mises de côté pour le retour.']},
  {kind:'wood', weight:9, resource:'wood', min:3, max:7, title:'Du bois de récupération',
    stories:['Des branches sèches jonchaient le passage. Quelques pièces solides ont été liées en fagot.',
      'Près d’un abri abandonné, plusieurs morceaux de bois étaient encore utilisables. Ils ont été emportés.']},
  {kind:'stone', weight:6, resource:'stone', min:2, max:5, title:'Des pierres utiles',
    stories:['Parmi les éboulis, des pierres se détachaient sans effort. Les plus faciles à tailler ont été retenues.',
      'Un vieux passage empierré avait perdu quelques dalles. Les fragments encore solides ont pris le chemin du village.']},
  {kind:'knowledge', weight:5, resource:'knowledge', min:1, max:3, title:'Les notes d’un voyageur',
    stories:['Des marques gravées sur une pierre indiquaient un ancien passage. Leur tracé a été recopié.',
      'Un feuillet à moitié effacé décrivait les alentours. Quelques indications lisibles ont été consignées.']}
];

const empty = {
  title:'Retour sans trouvaille',
  stories:['Le sentier a été suivi jusqu’à son terme. La route est mieux connue, mais rien d’utile n’a été trouvé.',
    'Après avoir fouillé les environs, il a fallu reprendre le chemin du village. Cette fois, la besace est restée vide.']
};

export function travelerRate(population, racialBonus = 1) {
  const base = population < 6 ? 16 : population < 10 ? 11 : population < 15 ? 7 : population < 30 ? 4 : 0;
  return Math.min(20, base * racialBonus);
}

// One draw per completed expedition. Unavailable encounters leave more room for an empty return.
export function expeditionOutcome(roll, travelerWeight, hasWildlife) {
  if (roll < travelerWeight) return 'traveler';
  let boundary = travelerWeight + (hasWildlife ? 20 : 0);
  if (roll < boundary) return 'wildlife';
  for (const find of finds) {
    boundary += find.weight;
    if (roll < boundary) return find.kind;
  }
  return 'empty';
}

export function expeditionRoll(trip) {
  const bytes = createHash('sha256').update(`report:${trip.id}:${trip.x}:${trip.y}`).digest();
  return {roll: bytes.readUInt32BE(0) / 2**32 * 100, variant: bytes[4], quantity: bytes[5]};
}

export function expeditionReport({kind, variant, quantity, maritime, newcomer, wildlife}) {
  if (kind === 'traveler' && newcomer) {
    return {kind, title:'Une rencontre sur la route',
      story:`Une halte inattendue a permis de faire la connaissance de ${newcomer.name}. La tribu peut lui proposer de rester.`,
      encounter: newcomer.name};
  }
  if (kind === 'wildlife' && wildlife) {
    return {kind, title:'Des traces dans les environs',
      story:'Des traces fraîches ont mené à un animal sauvage. La rencontre a été signalée au village pour décider de la suite.',
      encounter: wildlife.species};
  }
  const find = finds.find(item => item.kind === kind);
  if (!find) {
    return {kind:'empty', title:empty.title, story:maritime
      ? 'Les environs ont été explorés jusque dans les recoins les plus calmes. Rien d’utile n’a été repéré avant le retour.'
      : empty.stories[variant % empty.stories.length]};
  }
  const maritimeStories = {
    plants:'Des algues comestibles poussaient dans un coin abrité. Une petite récolte a été rapportée.',
    rations:'Une caisse étanche dérivait à proximité. Quelques rations bien emballées étaient encore intactes.',
    wood:'Du bois flotté s’était accumulé à l’abri du courant. Les morceaux encore solides ont été récupérés.',
    stone:'De petites pierres de lest ont été repérées près de débris. Les plus maniables ont été récupérées.',
    knowledge:'Des vestiges signalaient un ancien passage. Leur position et leurs marques ont été consignées.'
  };
  return {
    kind, title:maritime && kind === 'plants' ? 'Récolte d’algues' : find.title,
    story:maritime ? maritimeStories[kind] : find.stories[variant % find.stories.length],
    resource:find.resource, found:find.min + quantity % (find.max - find.min + 1)
  };
}

export function storableReward(found, stock, capacity) {
  return Math.min(found, Math.max(0, capacity - stock));
}
