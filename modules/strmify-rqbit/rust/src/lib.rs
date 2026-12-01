use std::{
    ffi::{c_char, CStr, CString},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use anyhow::{Context, Result};
use librqbit::{http_api::HttpApi, Api, DhtSessionConfig, Session, SessionOptions, SessionPersistenceConfig};
use librqbit_dualstack_sockets::{BindOpts, TcpListener};
use tokio::{runtime::Runtime, task::JoinHandle};

struct Engine {
    runtime: Runtime,
    session: Arc<Session>,
    http: JoinHandle<anyhow::Result<()>>,
    url: String,
}

// The native wrappers serialize calls too; this lock also protects JNI/C callers.
static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);

fn start(directory: PathBuf) -> Result<String> {
    let mut slot = ENGINE.lock().map_err(|_| anyhow::anyhow!("Engine lock failed"))?;
    if let Some(engine) = slot.as_ref() {
        if !engine.http.is_finished() {
            return Ok(engine.url.clone());
        }
        return Err(anyhow::anyhow!("Torrent streaming service stopped. Restart Strmify."));
    }
    std::fs::create_dir_all(&directory).context("Cannot create torrent storage")?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let (session, http, url) = runtime.block_on(async {
        let session = Session::new_with_opts(directory.clone(), SessionOptions {
            persistence: Some(SessionPersistenceConfig::Json {
                folder: Some(directory.join(".session")),
            }),
            // Avoid rqbit's OS-global configuration paths inside mobile sandboxes.
            dht: Some(DhtSessionConfig { persistence: None, ..Default::default() }),
            disable_local_service_discovery: true,
            ..Default::default()
        }).await?;
        let listener = TcpListener::bind_tcp("127.0.0.1:0".parse()?, BindOpts::default())?;
        let url = format!("http://127.0.0.1:{}", listener.bind_addr().port());
        let http = tokio::spawn(HttpApi::new(Api::new(session.clone(), None, None), None)
            .make_http_api_and_run(listener, None));
        Ok::<_, anyhow::Error>((session, http, url))
    })?;
    *slot = Some(Engine { runtime, session, http, url: url.clone() });
    Ok(url)
}

fn stop() {
    let Ok(mut slot) = ENGINE.lock() else { return };
    if let Some(engine) = slot.take() {
        engine.runtime.block_on(engine.session.stop());
        engine.http.abort();
        engine.runtime.shutdown_timeout(Duration::from_secs(2));
    }
}

fn start_json(directory: &str) -> String {
    match std::panic::catch_unwind(|| start(PathBuf::from(directory))) {
        Ok(Ok(url)) => serde_json::json!({ "url": url }).to_string(),
        // Do not forward library errors containing tracker URLs or private paths.
        _ => serde_json::json!({ "error": "Unable to start the torrent engine. Check available storage and restart Strmify." }).to_string(),
    }
}

/// `directory` must be a valid NUL-terminated UTF-8 string for the duration of this call.
/// Free the returned allocation with `strmify_rqbit_free` exactly once.
#[no_mangle]
pub unsafe extern "C" fn strmify_rqbit_start(directory: *const c_char) -> *mut c_char {
    let result = if directory.is_null() {
        serde_json::json!({ "error": "Missing torrent storage directory" }).to_string()
    } else {
        match CStr::from_ptr(directory).to_str() {
            Ok(path) => start_json(path),
            Err(_) => serde_json::json!({ "error": "Invalid storage directory" }).to_string(),
        }
    };
    CString::new(result).map(CString::into_raw).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "C" fn strmify_rqbit_stop() {
    let _ = std::panic::catch_unwind(stop);
}

/// Only pass a pointer returned by `strmify_rqbit_start`, once.
#[no_mangle]
pub unsafe extern "C" fn strmify_rqbit_free(value: *mut c_char) {
    if !value.is_null() { drop(CString::from_raw(value)); }
}

#[cfg(target_os = "android")]
mod android {
    use jni::{objects::{JObject, JString}, sys::jstring, JNIEnv};

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_strmifyrqbit_RqbitModule_nativeStart(
        mut env: JNIEnv, _this: JObject, directory: JString,
    ) -> jstring {
        let result = match env.get_string(&directory) {
            Ok(path) => super::start_json(&String::from(path)),
            Err(_) => "{\"error\":\"Invalid storage directory\"}".to_owned(),
        };
        env.new_string(result).map(JString::into_raw).unwrap_or(std::ptr::null_mut())
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_strmifyrqbit_RqbitModule_nativeStop(
        _env: JNIEnv, _this: JObject,
    ) {
        super::strmify_rqbit_stop();
    }
}
