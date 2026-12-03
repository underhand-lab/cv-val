const decoder = new TextDecoder();
const noSystemCall = () => -52; // Emscripten POSIX ENOSYS.
const badDescriptor = () => 8; // WASI EBADF.
const invalidArgument = 28; // WASI EINVAL.
const fault = 21; // WASI EFAULT.

export function cpuEngineHost() {
  let memory: WebAssembly.Memory | undefined;
  function range(pointer: number, length: number) {
    const buffer = memory?.buffer;
    if (!buffer || pointer < 0 || length < 0 || pointer > buffer.byteLength ||
        length > buffer.byteLength - pointer) throw new Error('Invalid Wasm engine memory range');
    return new DataView(buffer, pointer, length);
  }

  const imports = {
    env: {
      HaveOffsetConverter: () => 0,
      emscripten_notify_memory_growth: () => {},
      emscripten_asm_const_int(pointer: number) {
        const text = "{ return (typeof wasmOffsetConverter !== 'undefined'); }";
        const view = range(pointer, text.length + 1);
        if (view.getUint8(text.length) === 0 &&
            decoder.decode(new Uint8Array(view.buffer, view.byteOffset, text.length)) === text) return 0;
        throw new Error('Unsupported Emscripten constant');
      },
      __syscall_faccessat: noSystemCall,
      __syscall_getdents64: noSystemCall,
      __syscall_unlinkat: noSystemCall,
    },
    wasi_snapshot_preview1: {
      fd_close: badDescriptor,
      fd_read: badDescriptor,
      fd_seek: badDescriptor,
      fd_write(fd: number, vectors: number, count: number, written: number) {
        if (fd !== 1 && fd !== 2) return badDescriptor();
        if (count < 0 || count > 1024) return invalidArgument;
        try {
          const list = range(vectors, count * 8);
          let bytes = 0;
          for (let i = 0; i < count; i++) {
            const pointer = list.getUint32(i * 8, true);
            const length = list.getUint32(i * 8 + 4, true);
            range(pointer, length);
            bytes += length;
          }
          if (bytes > 0xffffffff) return invalidArgument;
          range(written, 4).setUint32(0, bytes, true);
          return 0;
        } catch { return fault; }
      },
      environ_get: () => 0,
      environ_sizes_get(count: number, bytes: number) {
        try {
          range(count, 4).setUint32(0, 0, true);
          range(bytes, 4).setUint32(0, 0, true);
          return 0;
        } catch { return fault; }
      },
      clock_time_get(clock: number, _precision: bigint, result: number) {
        if (clock !== 0 && clock !== 1) return invalidArgument;
        const milliseconds = clock === 0 ? Date.now() : performance.now();
        try {
          range(result, 8).setBigUint64(0, BigInt(Math.trunc(milliseconds * 1e6)), true);
          return 0;
        } catch { return fault; }
      },
      random_get(pointer: number, length: number) {
        if (length < 0 || length > 65_536) return invalidArgument;
        try {
          const view = range(pointer, length);
          crypto.getRandomValues(new Uint8Array(view.buffer, view.byteOffset, length));
          return 0;
        } catch { return fault; }
      },
      proc_exit(status: number) { throw new Error(`CPU Wasm engine exited (${status})`); },
    },
  };

  return { imports, setMemory(value: WebAssembly.Memory | undefined) { memory = value; } };
}
