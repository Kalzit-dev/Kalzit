import re, subprocess, sys, time
n = int(sys.argv[1])
def sh(*a): return subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace').stdout
ips = {}
for c in ('zabbix-db', 'zabbix-server', 'zabbix-web'):
    ips[sh('docker', 'inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', c).strip()] = c
print(ips, flush=True)
def named(l):
    for ip, c in ips.items():
        if ip: l = l.replace(f'] {ip} ', f'] {c} ')
    return l
failed = 0; again = 0; begin = time.time(); took = []
for i in range(1, n + 1):
    t = time.time(); since = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
    p = subprocess.run(['cargo', 'test', '--locked', '--lib', '--', '--ignored', '--show-output', 'datasources::contract::real::zabbix::'],
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    took.append(time.time() - t)
    ran = len(re.findall(r'^contract: zabbix .* ran$', p.stdout, re.M))
    more = [l for l in p.stdout.splitlines() if 'asked again' in l]
    again += len(more)
    for l in more: print(f'round {i}: {l}', flush=True)
    if p.returncode or ran != 7:
        failed += 1
        print(f'ROUND {i} FAILED, {ran} of 7 ran', flush=True)
        print('\n'.join(l for l in p.stdout.splitlines() if re.search(r'panicked|^\S+\.(create|delete|push|get|generate|login): |error|stdout ----$', l))[:6000])
        print('--- zabbix-web'); print('\n'.join(l for l in sh('docker', 'logs', '--since', since, 'zabbix-web').splitlines() if '" 200 ' not in l)[-5000:])
        print('--- zabbix-server'); print(sh('docker', 'logs', '--since', since, 'zabbix-server')[-4000:], flush=True)
    elif i % 10 == 0: print(f'round {i} passed, {took[-1]:.1f} s', flush=True)
log = [named(l) for l in sh('docker', 'logs', 'zabbix-db').splitlines()]
pid = lambda l: (re.match(r'\S+ \S+ \S+ \[(\d+)\]', l) or [None, None])[1]
dead = [i for i, l in enumerate(log) if 'deadlock detected' in l]
waits = [l for l in log if 'still waiting for' in l]
errors = {}
for l in log:
    m = re.search(r'\] (\S+) ERROR:  (.*)', l)
    if m: k = (m[1], re.sub(r'\d+', 'N', m[2])[:140]); errors[k] = errors.get(k, 0) + 1
for k, i in enumerate(dead[:25]):
    print(f'=== deadlock {k + 1}')
    j = i
    while j < len(log) and j < i + 16: print(log[j][:420]); j += 1
    if k < 6:
        pids = set(re.findall(r'Process (\d+) waits', '\n'.join(log[i:i + 8])))
        for q in pids:
            print(f'--- what {q} did before')
            print('\n'.join(l[:260] for l in [l for l in log[max(0, i - 20000):i] if pid(l) == q][-25:]))
print(f'=== SUMMARY rounds {n}, cases {7 * n}, failed rounds {failed}, asked again {again}, deadlocks {len(dead)}, '
      f'by client {[ (c, sum(f"] {c} " in log[i] for i in dead)) for c in ips.values()]}, lock waits over 1 s {len(waits)}, '
      f'median round {sorted(took)[len(took) // 2]:.1f} s, all {time.time() - begin:.0f} s')
for k, v in sorted(errors.items(), key=lambda x: -x[1])[:15]: print(v, *k)
left = sh('docker', 'exec', 'zabbix-db', 'psql', '-U', 'zabbix', '-Atc', "select 'left: hosts '||(select count(*) from hosts where host like 'kalzit_%')||', groups '||(select count(*) from hstgrp where name like 'kalzit_%')||', users '||(select count(*) from users where username like 'kalzit_%')")
print(left)
sys.exit(1 if failed else 0)
