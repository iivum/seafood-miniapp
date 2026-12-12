package com.seafood.shared.infra;

/** 导出文本字段时保留分隔符和换行，避免表格软件把用户输入当作公式。 */
public final class Csv {
    private Csv() {}

    public static String text(String value) {
        if (value == null) return "";
        String trimmed = value.stripLeading();
        if (!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0)) >= 0) value = "'" + value;
        if (value.indexOf(',') < 0 && value.indexOf('"') < 0
                && value.indexOf('\r') < 0 && value.indexOf('\n') < 0) {
            return value;
        }
        return "\"" + value.replace("\"", "\"\"") + "\"";
    }
}
