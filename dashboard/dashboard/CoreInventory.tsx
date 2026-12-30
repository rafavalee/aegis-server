import { useEffect, useState } from 'react';

type Snapshot = {
  measuredAt: string;
  containers: { name: string; image: string; state: string; status: string }[];
  backups: { name: string; time: number; size: number }[];
};
const date = new Intl.DateTimeFormat('pt-PT', {dateStyle:'short', timeStyle:'short', timeZone:'UTC'});
const size = new Intl.NumberFormat('pt-PT', {maximumFractionDigits:1});

export default function CoreInventory() {
  const [data, setData] = useState<Snapshot | null>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const response = await fetch('/api/servidor/inventario', {signal:controller.signal});
        if (!response.ok) throw new Error('Inventário indisponível');
        setData(await response.json());
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 30000);
      }
    }
    refresh();
    return () => {controller.abort();window.clearTimeout(timer);};
  }, []);
  return <section className="host-section">
    <div className="section-heading"><h2>Docker e backups</h2>
      {data && <small>Inventário recolhido em {date.format(new Date(data.measuredAt))} UTC</small>}</div>
    {error && <p role="status">Não foi possível atualizar o inventário.</p>}
    {data === undefined && !error && <p>A consultar inventário…</p>}
    {data === null && <p>À espera da primeira recolha no ASUS.</p>}
    {data && <>
      <h3>Contentores</h3>
      {data.containers.length ? <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table>
        <thead><tr><th>Nome</th><th>Imagem</th><th>Estado na recolha</th></tr></thead>
        <tbody>{data.containers.map(item => <tr key={item.name}><td>{item.name}</td><td>{item.image}</td>
          <td className={item.state === 'running' ? 'up' : 'unknown'}>{item.status}</td></tr>)}</tbody>
      </table></div> : <p>Sem contentores na recolha.</p>}
      <h3>Cópias do Nextcloud</h3>
      {data.backups.length ? <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table>
        <thead><tr><th>Arquivo</th><th>Modificado em UTC</th><th>Tamanho</th></tr></thead>
        <tbody>{data.backups.map(item => <tr key={item.name}><td>{item.name}</td>
          <td>{date.format(item.time)}</td><td>{size.format(item.size / 1024 ** 2)} MiB</td></tr>)}</tbody>
      </table></div> : <p>Sem arquivos encontrados na recolha.</p>}
    </>}
  </section>;
}
