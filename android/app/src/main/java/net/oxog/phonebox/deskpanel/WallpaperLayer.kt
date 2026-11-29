package net.oxog.phonebox.deskpanel

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.VideoView
import org.json.JSONArray
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Desk Hub Alpha: fundo animado da tela de repouso tocado FORA do WebView.
 * O decodificador de vídeo do WebView do J7 (Android 6) para de tocar depois de alguns segundos; o VideoView nativo usa
 * o decodificador do sistema. Os vídeos ficam em getExternalFilesDir/wallpapers (H.264 720p sem áudio) e podem ser
 * trocados pelo computador com `adb push`, sem reinstalar o app. Se o vídeo falhar ou travar, a camada some e avisa o
 * painel, que volta para a cena em CSS.
 */
class WallpaperLayer(private val activity: Activity, private val onClosed: (String) -> Unit) {
    val view = FrameLayout(activity)
    private val video = VideoView(activity)
    private val clock = TextView(activity)
    private val hint = TextView(activity)
    private val handler = Handler(Looper.getMainLooper())
    private val validName = Regex("[a-z0-9][a-z0-9-]{0,39}")
    private var current: String? = null
    private var lastPosition = -1
    private var stalls = 0
    private var ticks = 0
    // O Android 6 do J7 tem a tabela de fusos antiga (ainda aplica horário de verão no Brasil): a hora certa vem do WebView.
    private var utcOffsetMinutes: Int? = null

    private val dir: File get() = File(activity.getExternalFilesDir(null), "wallpapers").apply { mkdirs() }
    val visible get() = view.visibility == View.VISIBLE

    private fun dp(value: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, activity.resources.displayMetrics)

    init {
        view.visibility = View.GONE
        view.setBackgroundColor(Color.BLACK)
        view.addView(video, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        clock.setTextColor(0xE6D8E4FF.toInt())
        clock.setTextSize(TypedValue.COMPLEX_UNIT_SP, 52f)
        clock.typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
        clock.setShadowLayer(dp(12f), 0f, dp(2f), 0xF0000000.toInt())
        view.addView(clock, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START).apply {
            setMargins(dp(24f).toInt(), dp(14f).toInt(), 0, 0)
        })
        hint.text = "Toque para voltar"
        hint.setTextColor(0xCCE6ECF8.toInt())
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        hint.setShadowLayer(dp(8f), 0f, dp(1f), 0xF0000000.toInt())
        view.addView(hint, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply {
            setMargins(0, 0, dp(18f).toInt(), dp(12f).toInt())
        })
        view.setOnClickListener { hide(); onClosed("toque") }
        video.setOnPreparedListener { player ->
            player.isLooping = true
            player.setVolume(0f, 0f)
        }
        video.setOnErrorListener { _, what, extra ->
            Log.e(TAG, "erro do VideoView: what=$what extra=$extra (${current})")
            fail("erro")
            true
        }
    }

    /** Nomes (sem .mp4) dos fundos disponíveis, em ordem alfabética. */
    fun names(): JSONArray {
        val list = dir.listFiles { f -> f.isFile && f.name.endsWith(".mp4") }?.map { it.name.removeSuffix(".mp4") }
            ?.filter { validName.matches(it) }?.sorted() ?: emptyList()
        return JSONArray(list)
    }

    fun show(name: String, withClock: Boolean, offsetMinutes: Int? = null): Boolean {
        if (!validName.matches(name)) return false
        val file = File(dir, "$name.mp4")
        if (!file.isFile || file.length() == 0L) return false
        current = name
        utcOffsetMinutes = offsetMinutes?.takeIf { it in -840..840 }
        lastPosition = -1
        stalls = 0
        clock.visibility = if (withClock) View.VISIBLE else View.GONE
        updateClock()
        view.visibility = View.VISIBLE
        video.setVideoPath(file.absolutePath)
        video.start()
        handler.removeCallbacks(watchdog)
        handler.postDelayed(watchdog, WATCH_MS)
        Log.i(TAG, "mostrando $name")
        return true
    }

    fun hide() {
        handler.removeCallbacks(watchdog)
        if (view.visibility == View.VISIBLE) video.stopPlayback()
        view.visibility = View.GONE
        current = null
    }

    fun pause() { if (visible) { handler.removeCallbacks(watchdog); video.pause() } }
    fun resume() { if (visible) { stalls = 0; lastPosition = -1; video.start(); handler.postDelayed(watchdog, WATCH_MS) } }

    private fun fail(reason: String) {
        Log.e(TAG, "$reason em $current; voltando para a cena em CSS")
        hide()
        onClosed(reason)
    }

    private fun updateClock() {
        val format = SimpleDateFormat("HH:mm", Locale.getDefault())
        utcOffsetMinutes?.let { m -> format.timeZone = TimeZone.getTimeZone("GMT%s%02d:%02d".format(if (m < 0) "-" else "+", Math.abs(m) / 60, Math.abs(m) % 60)) }
        clock.text = format.format(Date())
    }

    // A cada 4 s: o relógio acompanha e a posição do vídeo precisa avançar; duas verificações seguidas paradas = travou.
    private val watchdog = object : Runnable {
        override fun run() {
            if (!visible) return
            updateClock()
            val position = video.currentPosition
            if (position == lastPosition || !video.isPlaying) stalls++ else stalls = 0
            lastPosition = position
            Log.i(TAG, "$current pos=${position}ms tocando=${video.isPlaying} paradas=$stalls")
            if (stalls >= 3) { fail("travou"); return }
            // intervalo alternado (4,0 s / 5,3 s): um vídeo de 4 s não cai sempre no mesmo ponto e parece parado
            ticks++
            handler.postDelayed(this, WATCH_MS + if (ticks % 2 == 0) 0L else 1300L)
        }
    }

    companion object {
        private const val TAG = "DeskWallpaper"
        private const val WATCH_MS = 4000L
    }
}
