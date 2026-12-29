// V16: ponto de entrada para as aplicações. Não abre portas: as de administração seguem por SSH.
const SITES=['rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com'];
const TUNNEL='ssh -L 8082:127.0.0.1:8082 -L 9443:127.0.0.1:9443 aegis@aegis-server';

export default function Apps(){
  return <section className="access-panel">
    <h2>Aplicações</h2>
    <h3>Administração</h3>
    <p>Pi-hole e Portainer só respondem no próprio servidor. No teu computador, abre um túnel e mantém o terminal aberto:</p>
    <code>{TUNNEL}</code>
    <p><a className="action-link" href="http://localhost:8082/admin" target="_blank" rel="noreferrer">Pi-hole ↗</a>{' '}
      <a className="action-link" href="https://localhost:9443" target="_blank" rel="noreferrer">Portainer ↗</a></p>
    <h3>Sites públicos</h3>
    <p>{SITES.map(host=><span key={host}><a className="action-link" href={'https://'+host} target="_blank" rel="noreferrer">{host} ↗</a>{' '}</span>)}</p>
    <small>Cada aplicação mantém o seu próprio login.</small>
  </section>;
}
