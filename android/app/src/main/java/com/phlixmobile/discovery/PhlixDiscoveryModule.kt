// android/app/src/main/java/com/phlixmobile/discovery/PhlixDiscoveryModule.kt
//
// S-monce-027 (finding mobile-once-028): the LAN multicast pump behind
// "Nearby servers". The iOS twin is
// ios/LocalPods/PhlixPlayer/PhlixDiscovery.swift (+ .m bridge); the JS seam is
// src/native/PhlixDiscovery.ts and the contract it must match byte-for-byte is
// PhlixDiscoveryInterface in src/native/types.ts.
//
// DUMB BY DESIGN: the native arm owns only the socket. Every protocol byte is
// produced and consumed in JS (src/services/discovery/**). It binds an
// EPHEMERAL UDP socket, joins each request's multicast group, sends the
// request payload to group:port, then collects every inbound datagram for the
// window and closes. It parses nothing. That split is what keeps the whole
// protocol surface unit-testable on node and adds no socket dependency to
// package.json.
//
// Why ephemeral (bind port 0), not :1900 / :5353: an SSDP search response is
// delivered UNICAST to the socket's ephemeral source port (RFC 2544 bis §3.2;
// the server's own searcher documents the same,
// phlix-server/src/Dlna/SsdpAdvertiser.php:232 — it binds 0.0.0.0:1900 only to
// ANSWER, not to search). Binding a well-known port here would collide with
// any other responder on the box and buy nothing for a client that only
// searches.
//
// Android multicast note: receiving on the group needs the WIFI_MULTICAST
// lock held for the window on some OEM stacks when the app is backgrounded; a
// foreground login screen holds the Wi-Fi normally, so the pump does not grab
// the lock. The on-device leg is recorded OWED as DV-004 in
// docs/device-verification.md — no emulator/device run happens in this venue
// (E3-native convention; this file is compile-gated by `build:android:debug`
// only).
package com.phlixmobile.discovery

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.MulticastSocket
import java.util.concurrent.Executors

class PhlixDiscoveryModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PhlixDiscovery"

    companion object {
        /** Cap the collected datagrams so a chatty segment cannot OOM the app. */
        private const val MAX_DATAGRAMS = 200
        private const val MAX_DATAGRAM_BYTES = 2048
    }

    @ReactMethod
    fun runProbe(requestsJson: String, timeoutMs: Int, promise: Promise) {
        // One worker thread owns the whole window; the RN bridge thread is
        // never blocked on a socket read.
        Executors.newSingleThreadExecutor().execute {
            val socket = try {
                // Ephemeral bind (port 0): the search response is delivered
                // UNICAST back to whatever source port sent the M-SEARCH /
                // PTR query, so binding a well-known port would only collide.
                MulticastSocket(0)
            } catch (e: Exception) {
                promise.reject("E_DISCOVERY_NATIVE", "socket bind failed: ${e.message}")
                return@execute
            }
            try {
                socket.timeToLive = 2 // LAN-scoped; never leaves the segment
                socket.soTimeout = 100 // poll the deadline in short slices
                val requests = parseRequests(requestsJson)
                    ?: run {
                        promise.reject("E_DISCOVERY_ARGS", "requestsJson is not a valid array")
                        return@execute
                    }

                val deadline = System.currentTimeMillis() + timeoutMs
                val captured = JSONArray()

                for (req in requests) {
                    val group = try {
                        InetAddress.getByName(req.group)
                    } catch (e: Exception) {
                        continue
                    }
                    socket.send(DatagramPacket(req.payload, req.payload.size, group, req.port))
                    collect(socket, req.protocol, deadline, captured)
                }

                promise.resolve(captured.toString())
            } catch (e: Exception) {
                promise.reject("E_DISCOVERY_NATIVE", "probe failed: ${e.message}")
            } finally {
                try {
                    socket.close()
                } catch (_: Exception) {
                    // closing a dead socket is not a probe failure
                }
            }
        }
    }

    /** Drain whatever is already queued on the socket until the deadline. */
    private fun collect(socket: MulticastSocket, protocol: String, deadline: Long, out: JSONArray) {
        val buf = ByteArray(MAX_DATAGRAM_BYTES)
        while (out.length() < MAX_DATAGRAMS && System.currentTimeMillis() < deadline) {
            val packet = DatagramPacket(buf, buf.size)
            try {
                socket.receive(packet)
            } catch (java.net.SocketTimeoutException) {
                continue // soTimeout slice elapsed; re-check the deadline
            } catch (e: Exception) {
                break // socket closed / hard error: stop draining
            }
            val data = Base64.encodeToString(packet.data, packet.offset, packet.length, Base64.NO_WRAP)
            out.put(JSONObject().put("protocol", protocol).put("data", data))
        }
    }

    private data class Req(val protocol: String, val group: String, val port: Int, val payload: ByteArray)

    private fun parseRequests(json: String): List<Req>? {
        return try {
            val arr = JSONArray(json)
            val list = ArrayList<Req>()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val protocol = o.optString("protocol")
                val group = o.optString("group")
                val port = o.optInt("port")
                val payloadB64 = o.optString("payloadBase64")
                if (protocol != "ssdp" && protocol != "mdns") continue
                if (group.isEmpty() || port < 1 || port > 65535) continue
                // Decode the base64 payload ONCE here and carry the raw bytes;
                // a round-trip through a String would re-encode via UTF-8 and
                // corrupt every byte >= 0x80 (the mDNS wire is full of them).
                val bytes = Base64.decode(payloadB64, Base64.NO_WRAP)
                list.add(Req(protocol, group, port, bytes))
            }
            list
        } catch (e: Exception) {
            null
        }
    }
}
