import json
import select
import subprocess
import threading

from files import HERE

QUESTIONS_PER_PROCESS = 60
LONGEST_ANSWER_SECONDS = 400


class LineProcess:
    def __init__(self, command):
        self.process = subprocess.Popen(
            command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )

    def answer(self, line):
        self.process.stdin.write(line.encode() + b"\n")
        self.process.stdin.flush()
        if not select.select([self.process.stdout], [], [], LONGEST_ANSWER_SECONDS)[0]:
            raise TimeoutError("no answer in time")
        answer = self.process.stdout.readline()
        if not answer:
            raise BrokenPipeError("the process ended")
        return answer.decode()

    def stop(self):
        self.process.kill()
        self.process.communicate()


class LineProcessPool:
    def __init__(self, command):
        self.command = command
        self.this_thread = threading.local()
        self.running = set()
        self.lock = threading.Lock()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        for process in list(self.running):
            process.stop()

    def answer(self, line):
        thread = self.this_thread
        if getattr(thread, "answered", 0) >= QUESTIONS_PER_PROCESS:
            self.stop_own()
        if getattr(thread, "process", None) is None:
            thread.process, thread.answered = LineProcess(self.command), 0
            with self.lock:
                self.running.add(thread.process)
        thread.answered += 1
        try:
            return thread.process.answer(line)
        except (TimeoutError, BrokenPipeError):
            self.stop_own()
            return None

    def stop_own(self):
        thread = self.this_thread
        thread.process.stop()
        with self.lock:
            self.running.discard(thread.process)
        thread.process, thread.answered = None, 0


class Inspector(LineProcessPool):
    def __init__(self):
        super().__init__(["node", str(HERE / "inspect-games.ts")])

    def ask(self, question, jar, attributes, **details):
        text = "".join(f"{key}: {value}\n" for key, value in attributes.items())
        answer = self.answer(json.dumps({"ask": question, "jar": str(jar), "attributes": text, **details}))
        return json.loads(answer) if answer else {"bad": "no answer"}


def width_and_height(screen):
    return [int(side) for side in screen.split("x")]
