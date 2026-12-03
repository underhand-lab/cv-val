use wasmi::{
    Caller, Config, Engine, Extern, Linker, Memory, Module, Store, StoreLimits, StoreLimitsBuilder,
    TypedFunc,
};

const MEMORY_LIMIT: usize = 512 * 1024 * 1024;
const OUTPUT_LIMIT: usize = 1024 * 1024;
const FUEL_LIMIT: u64 = 100_000_000;

struct State {
    inputs: Vec<Vec<u8>>,
    limits: StoreLimits,
}

pub struct Mapper {
    store: Store<State>,
    process: TypedFunc<(), i32>,
    ptr: TypedFunc<(), i32>,
    len: TypedFunc<(), i32>,
    memory: Memory,
    fuel_added: u64,
}

impl Mapper {
    pub fn new(bytes: &[u8]) -> Result<Self, String> {
        let mut config = Config::default();
        config.consume_fuel(true);
        let engine = Engine::new(&config);
        let module = Module::new(&engine, bytes).map_err(|error| error.to_string())?;
        let mut linker = Linker::<State>::new(&engine);
        linker
            .func_wrap(
                "cvval_stage",
                "input_size",
                |caller: Caller<'_, State>, index: i32| -> i32 {
                    usize::try_from(index)
                        .ok()
                        .and_then(|i| caller.data().inputs.get(i))
                        .and_then(|data| i32::try_from(data.len()).ok())
                        .unwrap_or(-1)
                },
            )
            .map_err(|error| error.to_string())?;
        linker
            .func_wrap(
                "cvval_stage",
                "input_read",
                |mut caller: Caller<'_, State>, index: i32, pointer: i32, length: i32| -> i32 {
                    let Some(input) = usize::try_from(index)
                        .ok()
                        .and_then(|i| caller.data().inputs.get(i))
                        .cloned()
                    else {
                        return -1;
                    };
                    let (Ok(pointer), Ok(length)) =
                        (usize::try_from(pointer), usize::try_from(length))
                    else {
                        return -1;
                    };
                    if length != input.len() {
                        return -1;
                    }
                    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
                        return -1;
                    };
                    if memory.write(&mut caller, pointer, &input).is_err() {
                        return -1;
                    }
                    length as i32
                },
            )
            .map_err(|error| error.to_string())?;
        let limits = StoreLimitsBuilder::new()
            .memory_size(MEMORY_LIMIT)
            .memories(1)
            .instances(1)
            .table_elements(10_000)
            .build();
        let mut store = Store::new(
            &engine,
            State {
                inputs: Vec::new(),
                limits,
            },
        );
        store.limiter(|state| &mut state.limits);
        store
            .add_fuel(FUEL_LIMIT)
            .map_err(|error| error.to_string())?;
        let instance = linker
            .instantiate(&mut store, &module)
            .map_err(|error| error.to_string())?
            .ensure_no_start(&mut store)
            .map_err(|error| error.to_string())?;
        let process = instance
            .get_typed_func::<(), i32>(&store, "cv_stage_process")
            .map_err(|error| error.to_string())?;
        let ptr = instance
            .get_typed_func::<(), i32>(&store, "cv_stage_output_ptr")
            .map_err(|error| error.to_string())?;
        let len = instance
            .get_typed_func::<(), i32>(&store, "cv_stage_output_len")
            .map_err(|error| error.to_string())?;
        let memory = instance
            .get_memory(&store, "memory")
            .ok_or("Missing mapper memory")?;
        Ok(Self {
            store,
            process,
            ptr,
            len,
            memory,
            fuel_added: FUEL_LIMIT,
        })
    }

    pub fn run(&mut self, inputs: Vec<Vec<u8>>) -> Result<serde_json::Value, String> {
        let consumed = self
            .store
            .fuel_consumed()
            .ok_or("Fuel accounting unavailable")?;
        let remaining = self
            .fuel_added
            .checked_sub(consumed)
            .ok_or("Invalid fuel accounting")?;
        let refill = FUEL_LIMIT
            .checked_sub(remaining)
            .ok_or("Invalid fuel accounting")?;
        self.store
            .add_fuel(refill)
            .map_err(|error| error.to_string())?;
        self.fuel_added = self
            .fuel_added
            .checked_add(refill)
            .ok_or("Fuel accounting overflow")?;
        self.store.data_mut().inputs = inputs;
        let result = self.process_input();
        self.store.data_mut().inputs.clear();
        result
    }

    fn process_input(&mut self) -> Result<serde_json::Value, String> {
        if self
            .process
            .call(&mut self.store, ())
            .map_err(|error| error.to_string())?
            != 0
        {
            return Err("Mapper process failed".into());
        }
        let pointer = usize::try_from(
            self.ptr
                .call(&mut self.store, ())
                .map_err(|error| error.to_string())?,
        )
        .map_err(|_| "Invalid output pointer")?;
        let size = usize::try_from(
            self.len
                .call(&mut self.store, ())
                .map_err(|error| error.to_string())?,
        )
        .map_err(|_| "Invalid output size")?;
        if size == 0 || size > OUTPUT_LIMIT {
            return Err("Invalid mapper output size".into());
        }
        let mut output = vec![0; size];
        self.memory
            .read(&self.store, pointer, &mut output)
            .map_err(|error| error.to_string())?;
        serde_json::from_slice(&output).map_err(|error| error.to_string())
    }
}
