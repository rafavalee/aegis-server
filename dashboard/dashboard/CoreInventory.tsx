import { useEffect, useState } from 'react';

type Snapshot = { measuredAt: number; containers: { name: string; version: string | null; days: number | null; restarts: number | null }[] };
const date = new Intl.DateTimeFormat('pt-PT', {dateStyle:'short', timeStyle:'short'});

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
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 60000);
      }
    }
    refresh();
    return () => {controller.abort();window.clearTimeout(timer);};
  }, []);
  return <section className="host-section">
    <div className="section-heading"><h2>Containers a correr</h2>
      {data && <small>{data.containers.length} · lidos em {date.format(data.measuredAt * 1000)}</small>}</div>
    {error && <p role="status">Não foi possível atualizar o inventário.</p>}
    {data === undefined && !error && <p>A consultar inventário…</p>}
    {data === null && <p role="status">Sem inventário recente do Docker.</p>}
    {data && <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table>
      <thead><tr><th>Nome</th><th>Versão indicada</th><th>Imagem criada</th><th>Reinícios</th></tr></thead>
      <tbody>{data.containers.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.version ?? '—'}</td>
        <td>{c.days === null ? '—' : c.days === 0 ? 'hoje' : c.days === 1 ? 'há 1 dia' : 'há ' + c.days + ' dias'}</td><td>{c.restarts ?? '—'}</td></tr>)}</tbody>
    </table></div>}
  </section>;
}
