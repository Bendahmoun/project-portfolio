using System;
using System.Linq;

namespace NetControl
{
    public static class DeviceSearch
    {
        public static bool Matches(PC pc, string query, bool familyOnly = false)
        {
            if (pc == null || (familyOnly && !pc.IsAllowed)) return false;
            query = query?.Trim();
            if (string.IsNullOrEmpty(query)) return true;
            if (new[] { pc.Name, pc.Hostname, pc.Vendor, pc.DeviceLabel, pc.CategoryName, pc.IpDisplay, pc.MacFormatted }
                .Any(value => value?.Contains(query, StringComparison.OrdinalIgnoreCase) == true)) return true;
            string compact = query.Replace(":", "").Replace("-", "");
            return compact.Length >= 2 && compact.All(Uri.IsHexDigit) &&
                pc.MacDisplay.Contains(compact, StringComparison.OrdinalIgnoreCase);
        }
    }
}
