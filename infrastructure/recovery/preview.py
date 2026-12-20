"""Read a local JSON file containing items, groups, pins and tag. No repository access."""
import sys, json, re
def require(ok,msg):
    if not ok:
        raise RuntimeError(msg)

def select(items,groups,pins,tag):
    ids={s['id'] for s in items}
    require(len(ids)==len(items) and all(re.fullmatch('[a-f0-9]{64}',x) for x in ids),'Invalid inventory')
    require(len(groups)==1 and len({s['hostname'] for s in items})==1,'Unexpected host groups')
    require(all(tag in (s.get('tags') or []) for s in items),'Unexpected snapshot class')
    protected={s['id'] for s in items if 'milestone' in s['tags']}
    for prefix in pins:
        match=[x for x in ids if x.startswith(prefix)]
        require(len(match)==1,'Missing or ambiguous milestone '+prefix)
        protected.add(match[0])
    keep,remove=[{s['id'] for s in groups[0].get(k) or []} for k in ('keep','remove')]
    require(not keep & remove and keep|remove==ids,'Inconsistent dry run')
    require(len(keep)>=min(3,len(ids)) and max(items,key=lambda s:s['time'])['id'] in keep,'Latest recovery point at risk')
    return sorted(remove-protected)


if __name__ == '__main__':
    with open(sys.argv[1], encoding='utf8') as f:
        data=json.load(f)
    require(bool(data['pins']), 'Declare protected milestones first')
    print(json.dumps({'would_remove': select(**data)}))
