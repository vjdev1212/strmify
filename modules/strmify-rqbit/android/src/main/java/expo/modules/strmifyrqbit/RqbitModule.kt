package expo.modules.strmifyrqbit

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.URI
import java.util.concurrent.Executors
import org.json.JSONObject

class RqbitModule : Module() {
  private external fun nativeStart(downloadDir: String): String
  private external fun nativeStop()

  override fun definition() = ModuleDefinition {
    Name("StrmifyRqbit")

    AsyncFunction("start") { promise: Promise ->
      // Capture the application directory before the app context can be destroyed.
      val filesDir = appContext.reactContext?.noBackupFilesDir
      executor.execute {
        try {
          checkNotNull(filesDir) { "The application context is unavailable." }
          loadLibrary()
          val directory = File(filesDir, "StrmifyRqbit")
          check(directory.isDirectory || directory.mkdirs()) { "Could not create the torrent download directory." }
          val response = JSONObject(nativeStart(directory.absolutePath))
          if (response.has("error")) throw IllegalStateException(response.getString("error"))
          val value = response.getString("url")
          val url = URI(value)
          if (url.scheme != "http" || url.host != "127.0.0.1" || url.port !in 1..65535) {
            nativeStop()
            throw IllegalStateException("The embedded torrent service returned an invalid URL.")
          }
          promise.resolve(value)
        } catch (error: Exception) {
          promise.reject("ERR_RQBIT_START", error.message, error)
        } catch (error: LinkageError) {
          promise.reject("ERR_RQBIT_LIBRARY", "The embedded torrent library could not be loaded.", error)
        }
      }
    }

    AsyncFunction("stop") { promise: Promise ->
      executor.execute {
        try {
          if (libraryLoaded) nativeStop()
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject("ERR_RQBIT_STOP", error.message, error)
        }
      }
    }

    OnDestroy {
      // Do not shut down the process-wide executor: a new JS runtime may reuse it.
      executor.execute { if (libraryLoaded) nativeStop() }
    }
  }

  companion object {
    private val executor = Executors.newSingleThreadExecutor { task ->
      Thread(task, "StrmifyRqbit").apply { isDaemon = true }
    }
    // Accessed only on executor.
    private var libraryLoaded = false

    private fun loadLibrary() {
      if (!libraryLoaded) {
        System.loadLibrary("strmify_rqbit")
        libraryLoaded = true
      }
    }
  }
}
