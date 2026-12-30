# Runs the Linux app's Reports and its switch (linux-app/waffles-app.py) as they are, without a desktop, and prints what
# would have been posted. ../reports.test.ts says what to do, on stdin. Nothing leaves.
import importlib.util, json, os, queue, sys, threading, time, types


class Any:  # stands in for GTK
    def __getattr__(self, _):
        return Any()

    def __call__(self, *_a, **_k):
        return Any()


gi, repository = types.ModuleType('gi'), types.ModuleType('gi.repository')
gi.require_version = lambda *_: None
for name in ('GLib', 'Gdk', 'Gtk', 'WebKit2', 'AyatanaAppIndicator3'):
    setattr(repository, name, Any())
sys.modules.update({'gi': gi, 'gi.repository': repository})
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('waffles_app', sys.argv[1])
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)

window = queue.Queue()  # what GTK's own thread is asked to do
app.GLib = types.SimpleNamespace(idle_add=window.put)
threading.Thread(target=lambda: [window.get()() for _ in iter(int, 1)], daemon=True).start()
system = {'ID': 'ubuntu', 'VERSION_ID': '24.04'}
app.platform.freedesktop_os_release = lambda: system
own = app.reports.post
app.reports.post = lambda to, body: print(f'{to}\t{json.dumps(body)}', flush=True)
app.RELEASE = app.RELEASE or {'version': '0.2.5', 'build': '202612250600', 'reports': app.reports._from_source()}
if os.environ.get('REPORTS_ID'):  # as with this word in the list
    app.RELEASE['reports']['id'] = os.environ['REPORTS_ID']
os.makedirs(app.HOME, exist_ok=True)
for line in sys.stdin:
    ask = json.loads(line)
    if 'share' in ask and ask['share'] != app.sharing():
        app.App.toggle_usage(Any())
    if 'elsewhere' in ask:
        app.HOME = app.DEFAULT_HOME + ('-other' if ask['elsewhere'] else '')
    if 'build' in ask:
        app.RELEASE['build'] = ask['build']
    if 'system' in ask:
        system = ask['system']
    if 'post' in ask:
        app.reports.post = lambda _to, body, there=ask['post']: own(there, body)
    if 'stall' in ask:
        app.reports.post = lambda *_: time.sleep(3600)
    began = time.monotonic()
    if 'send' in ask:
        app.reports.send(ask['send'], ask['facts'])
    if 'engine' in ask:
        it = types.SimpleNamespace(paused=False, ended=0, ends=0, missing=False, signed_in=None, rebuild=lambda: None, keep_page=lambda: None, tell=lambda: None)
        app.rpc = lambda *_: None
        for end in ask['engine']:
            app.health, app.engine_end = (lambda: None if end else {'base': '', 'signedIn': True}), (lambda: end and tuple(end))
            app.App._poll(it)
    for _ in range(ask.get('look', 0)):
        app.Updater(lambda: None)._check(False)
    if 'status' in ask:
        app.reports.from_engine(ask['status'])
    if 'window' in ask:
        seen, over = list(ask['window']), threading.Event()

        def look():
            now = seen.pop(0) if seen else over.set()
            if type(now) is not str and now:
                time.sleep(now)
            return '' if type(now) is not str and now else now
        app.Watch(look).opened.set()
        over.wait()
        time.sleep(0.2)
    if 'wait' not in ask:
        app.reports.line.join()
    print('done', round((time.monotonic() - began) * 1000), flush=True)
