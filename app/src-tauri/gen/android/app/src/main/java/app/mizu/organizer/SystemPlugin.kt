package app.mizu.organizer

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import androidx.activity.result.ActivityResult
import androidx.core.view.WindowCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException
import kotlin.concurrent.thread

@InvokeArg
class Link {
  lateinit var url: String
}

@InvokeArg
class Bars {
  var dark = false
}

@InvokeArg
class SharedFile {
  lateinit var name: String
}

private const val SHARED_ACCESS =
  Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

/** Answers `android.rs`, which checks the arguments first. */
@TauriPlugin
class SystemPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun openLink(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(invoke.parseArgs(Link::class.java).url))
    try {
      activity.startActivity(intent.addCategory(Intent.CATEGORY_BROWSABLE))
      invoke.resolve()
    } catch (error: ActivityNotFoundException) {
      invoke.reject("no app opens this address", error)
    }
  }

  @Command
  fun paintBars(invoke: Invoke) {
    val light = !invoke.parseArgs(Bars::class.java).dark
    activity.runOnUiThread {
      val window = activity.window
      WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = light
        isAppearanceLightNavigationBars = light
      }
      invoke.resolve()
    }
  }

  @Command
  fun leave(invoke: Invoke) {
    activity.moveTaskToBack(true)
    invoke.resolve()
  }

  /** Opens the system chooser at the folder of the records shared with other devices. */
  @Command
  fun chooseFolder(invoke: Invoke) {
    val authority = "com.android.externalstorage.documents"
    val folder = "primary:${invoke.parseArgs(SharedFile::class.java).name}"
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
      .putExtra(
        DocumentsContract.EXTRA_INITIAL_URI,
        DocumentsContract.buildDocumentUri(authority, folder),
      )
    startActivityForResult(invoke, intent, "keepFolder")
  }

  @ActivityCallback
  fun keepFolder(invoke: Invoke, result: ActivityResult) {
    val folder = result.data?.data
    if (result.resultCode == Activity.RESULT_OK && folder != null) {
      val resolver = activity.contentResolver
      // Only the last choice counts.
      resolver.persistedUriPermissions.filter { it.uri != folder }.forEach {
        resolver.releasePersistableUriPermission(it.uri, SHARED_ACCESS)
      }
      resolver.takePersistableUriPermission(folder, SHARED_ACCESS)
    }
    // Going back without a choice changes nothing, and the next look says so.
    invoke.resolve()
  }

  @Command
  fun listFolder(invoke: Invoke) = onFolder(invoke) { folder ->
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(
      folder,
      DocumentsContract.getTreeDocumentId(folder),
    )
    val columns = arrayOf(
      Document.COLUMN_DISPLAY_NAME,
      Document.COLUMN_SIZE,
      Document.COLUMN_LAST_MODIFIED,
      Document.COLUMN_MIME_TYPE,
    )
    val files = JSArray()
    val rows = activity.contentResolver.query(children, columns, null, null, null)
      ?: throw IOException("the folder did not answer")
    rows.use {
      while (it.moveToNext()) {
        if (it.getString(3) != Document.MIME_TYPE_DIR) {
          val file = JSObject()
          file.put("name", it.getString(0))
          file.put("size", it.getLong(1))
          file.put("modified", it.getLong(2))
          files.put(file)
        }
      }
    }
    JSObject().apply { put("files", files) }
  }

  @Command
  fun readFile(invoke: Invoke) = onFolder(invoke) { folder ->
    val stream = activity.contentResolver.openInputStream(fileIn(folder, invoke))
      ?: throw IOException("the file did not open")
    val text = stream.bufferedReader().use { it.readText() }
    JSObject().apply { put("text", text) }
  }

  @Command
  fun removeFile(invoke: Invoke) = onFolder(invoke) { folder ->
    DocumentsContract.deleteDocument(activity.contentResolver, fileIn(folder, invoke))
    null
  }

  private fun fileIn(folder: Uri, invoke: Invoke): Uri {
    val name = invoke.parseArgs(SharedFile::class.java).name
    val id = "${DocumentsContract.getTreeDocumentId(folder)}/$name"
    return DocumentsContract.buildDocumentUriUsingTree(folder, id)
  }

  /** Runs `work` with the chosen folder, away from the thread that draws the page. */
  private fun onFolder(invoke: Invoke, work: (Uri) -> JSObject?) {
    thread {
      try {
        val folder = activity.contentResolver.persistedUriPermissions
          .firstOrNull { it.isReadPermission && it.isWritePermission }
        if (folder == null) {
          invoke.reject("folder not chosen")
        } else {
          val answer = work(folder.uri)
          if (answer == null) invoke.resolve() else invoke.resolve(answer)
        }
      } catch (error: Exception) {
        // A provider can fail in many ways, and all of them mean the same here.
        invoke.reject(error.message ?: error.toString())
      }
    }
  }
}
