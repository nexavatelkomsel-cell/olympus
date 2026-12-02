"""Private JSONL host for native quiet CLI turns; one profile per process.

ACP changes platform toolsets/interactive approval semantics. Embed the installed CLI
instead so profiles, auth, SOUL, memory, tool policies and run budget stay native.
ponytail: pinned installed CLI internals; re-run real smoke test after Hermes upgrades.
"""
import contextlib
import json
import os
import sys

sys.path.insert(0, '/opt/hermes')
profile = sys.argv[1]
sys.argv = ['hermes', '-p', profile]
protocol = sys.stdout
with contextlib.redirect_stdout(sys.stderr):
    import hermes_cli.main  # native early profile resolution + dotenv/bootstrap
    import cli as native
    from hermes_cli.plugins import get_plugin_manager
    from hermes_cli.quiet_single_query import bind_quiet_session_key

os.environ['HERMES_SESSION_SOURCE'] = 'tool'
os.environ['HERMES_SINGLE_QUERY_SESSION'] = '1'
os.environ['HERMES_INTERACTIVE'] = '1'
instance = None


class ResultSink:
    def __init__(self):
        self.result = None

    def emit_result(self, result, session_id='', exit_code=0):
        self.result = result
        return exit_code


def close():
    if instance is not None:
        with contextlib.redirect_stdout(sys.stderr):
            native._finalize_single_query(instance)


try:
    for raw in sys.stdin:
        request = json.loads(raw)
        try:
            with contextlib.redirect_stdout(sys.stderr):
                requested = request.get('sessionId')
                if instance is not None and requested != instance.session_id:
                    close()
                    instance = None
                if instance is None:
                    instance = native._build_cli_from_args(
                        None, None, None, None, None, None, None, 240,
                        False, False, requested, False, False, False, None)
                    instance._single_query_mode = True
                    get_plugin_manager()._cli_ref = instance
                    native._install_single_query_signal_handlers(instance)
                if not instance._claim_active_session('cli', stderr=True):
                    raise RuntimeError('Active session limit reached')
                if not instance._ensure_runtime_credentials():
                    raise RuntimeError('Hermes credentials unavailable')
                route = instance._resolve_turn_agent_config(request['input'])
                if route['signature'] != instance._active_agent_route_signature:
                    instance.agent = None
                if not instance._init_agent(model_override=route['model'], runtime_override=route['runtime'], request_overrides=route.get('request_overrides')):
                    raise RuntimeError('Hermes agent initialization failed')
                native._configure_quiet_agent(instance.agent)
                sink = ResultSink()
                try:
                    native._run_quiet_single_query(instance, request['input'], emitter=sink)
                except SystemExit:
                    pass  # native one-shot exit; preserve live agent for the next turn
                result = sink.result
                if not isinstance(result, dict):
                    raise RuntimeError('Hermes returned no turn result')
                instance.conversation_history = result.get('messages') or instance.conversation_history
                native._sync_cli_session_id_from_agent(instance)
                code = native._single_query_exit_code(result)
                response = {'type': 'result', 'text': result.get('final_response') or '', 'error': result.get('error'), 'session_id': instance.session_id, 'exit_code': code}
                if instance._session_db:
                    instance._session_db.flush_token_counts()
        except Exception:
            # No raw exception/log output on protocol channel: provider diagnostics can contain secrets.
            response = {'type': 'result', 'text': '', 'error': 'Hermes turn failed; inspect server provider/profile.', 'exit_code': 1}
        protocol.write(json.dumps(response, ensure_ascii=False) + '\n')
        protocol.flush()
finally:
    close()
