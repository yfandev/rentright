package com.rentright.app.data

import org.json.JSONArray
import org.json.JSONObject

/** Null-safe helpers over org.json (which returns "null" strings / 0 for missing values). */
fun JSONObject.str(name: String): String? {
    if (!has(name) || isNull(name)) return null
    val v = opt(name)
    return when (v) {
        is String -> v
        is Number, is Boolean -> v.toString()
        else -> null
    }
}

fun JSONObject.long(name: String): Long? {
    if (!has(name) || isNull(name)) return null
    return when (val v = opt(name)) {
        is Number -> v.toLong()
        is String -> v.toLongOrNull()
        else -> null
    }
}

fun JSONObject.bool(name: String): Boolean = has(name) && !isNull(name) && optBoolean(name, false)

fun JSONObject.obj(name: String): JSONObject? = if (has(name) && !isNull(name)) optJSONObject(name) else null

fun JSONObject.arr(name: String): JSONArray? = if (has(name) && !isNull(name)) optJSONArray(name) else null

fun JSONObject.strings(name: String): List<String> {
    val a = arr(name) ?: return emptyList()
    return (0 until a.length()).mapNotNull { i -> a.opt(i)?.takeIf { it is String } as String? }
}

fun <T> JSONObject.list(name: String, f: (JSONObject) -> T): List<T> {
    val a = arr(name) ?: return emptyList()
    return (0 until a.length()).mapNotNull { i -> a.optJSONObject(i)?.let(f) }
}

fun jsonOf(vararg pairs: Pair<String, Any?>): JSONObject {
    val o = JSONObject()
    for ((k, v) in pairs) if (v != null) o.put(k, v)
    return o
}
