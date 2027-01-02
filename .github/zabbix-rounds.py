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
def psql(q, db='postgres'): return sh('docker', 'exec', 'zabbix-db', 'psql', '-U', 'zabbix', '-d', db, '-Atc', q).strip()
def until_ready():
    for _ in range(120):
        out = sh('curl', '-s', 'http://127.0.0.1:8088/api_jsonrpc.php', '-H', 'Content-Type: application/json-rpc', '-d',
                 '{"jsonrpc":"2.0","method":"user.login","params":{"username":"Admin","password":"zabbix"},"id":1}')
        if '"result"' in out: return
        time.sleep(0.5)
    sys.exit('Zabbix did not come back: ' + out)
# The database as it is when the job finds Zabbix ready, kept as a template for every round.
sh('docker', 'stop', 'zabbix-server')
print('kept:', psql("select pg_terminate_backend(pid) from pg_stat_activity where datname='zabbix'"), psql('create database fresh template zabbix'))
print('counters in the fresh database:', psql('select table_name, nextid from ids order by 1', 'fresh').replace('\n', ' '))
def fresh():
    sh('docker', 'stop', 'zabbix-server')
    gone = psql('drop database zabbix with (force)'); made = psql('create database zabbix template fresh')
    if (gone, made) != ('DROP DATABASE', 'CREATE DATABASE'): sys.exit(f'no fresh database: {gone} {made}')
    sh('docker', 'start', 'zabbix-server'); until_ready()
# Shows that the log below would hold a deadlock: two sessions that lock each other on purpose.
two = [subprocess.Popen(['docker', 'exec', 'zabbix-db', 'psql', '-U', 'zabbix', '-c', f"do $$ begin perform pg_advisory_lock({a}); perform pg_sleep(1); perform pg_advisory_lock({b}); end $$"]) for a, b in ((1, 2), (2, 1))]
for p in two: p.wait()
failed = 0; again = 0; begin = time.time(); took = []
for i in range(1, n + 1):
    fresh(); t = time.time(); since = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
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
wrong = [i for i, l in enumerate(log) if '] zabbix-web ERROR: ' in l or '] zabbix-server ERROR: ' in l]
for k, i in enumerate(wrong[:30]):
    print(f'=== error {k + 1}')
    print('\n'.join(l[:400] for l in log[i:i + 6]))
    if k < 5:
        print('--- the session before'); print('\n'.join(l[:220] for l in [l for l in log[max(0, i - 5000):i] if pid(l) == pid(log[i])][-14:]))
        print('--- every session on ids before'); print('\n'.join(l[:220] for l in [l for l in log[max(0, i - 5000):i] if re.search(r'\bids\b', l)][-12:]))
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
