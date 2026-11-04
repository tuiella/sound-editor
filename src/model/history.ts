// 되돌리기와 다시 하기. 바꾸기 전의 프로젝트를 JSON으로 쌓는다(소리 파일 자체는 쌓지 않는다).
// 같은 열쇠로 0.8초 안에 이어진 변경(막대를 끄는 동안)은 한 걸음으로 친다.

export class History {
  private undoS: string[] = [];
  private redoS: string[] = [];
  private lastKey = '';
  private lastAt = 0;
  constructor(private max = 150) {}

  record(before: string, key = '') {
    const now = Date.now();
    if (key && key === this.lastKey && now - this.lastAt < 800) { this.lastAt = now; return; }
    this.undoS.push(before);
    if (this.undoS.length > this.max) this.undoS.shift();
    this.redoS = [];
    this.lastKey = key; this.lastAt = now;
  }

  undo(current: string): string | null {
    const prev = this.undoS.pop(); if (prev === undefined) return null;
    this.redoS.push(current); this.lastKey = '';
    return prev;
  }

  redo(current: string): string | null {
    const next = this.redoS.pop(); if (next === undefined) return null;
    this.undoS.push(current); this.lastKey = '';
    return next;
  }

  clear() { this.undoS = []; this.redoS = []; this.lastKey = ''; }
  get canUndo() { return this.undoS.length > 0; }
  get canRedo() { return this.redoS.length > 0; }
}
