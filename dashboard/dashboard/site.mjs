// O que é próprio desta instalação. Noutro sítio, troca os nomes com infrastructure/platform/personalizar.py.
// A ordem dos sites é a do coletor dashboard/edge.py: a posição liga cada site às suas sondas.
export const SITES=['rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com'];
// O container que serve cada site, pela mesma ordem.
export const SITE_CONTAINERS=[/^rafael-vale-portfolio-portfolio/,/^aegis-share-gateway/,/^cherie-gateway/];
export const TUNNEL='ssh -L 8082:127.0.0.1:8082 -L 9443:127.0.0.1:9443 aegis@aegis-server';
// url com :PORTA abre no endereço da tailnet. optional: só aparece depois de instalada.
// container: que nome tem no Docker. site: posição em SITES. local: só abre com o túnel SSH.
export const APPS=[
  {id:'nextcloud',name:'Nextcloud',detail:'Ficheiros',url:'nextcloud',container:/(^|-)nextcloud-app(-|$)|^nextcloud(-app)?-1$/},
  {id:'immich',name:'Immich',detail:'Fotografias',url:':8454',optional:true,container:/^immich-server(-|$)/},
  {id:'pihole',name:'Pi-hole',detail:'Filtragem DNS',url:'http://localhost:8082/admin',local:true,container:/^pihole(-|$)/},
  {id:'portainer',name:'Portainer',detail:'Containers',url:'https://localhost:9443',local:true,container:/^portainer(-|$)/},
  ...SITES.map((host,site)=>({id:'site'+site,name:host,detail:'Site público',url:'https://'+host,site})),
];
