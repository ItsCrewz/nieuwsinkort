import importlib.util
import pathlib
import sys
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/pipeline'))
spec = importlib.util.spec_from_file_location('filmpjes', ROOT / 'scripts/pipeline/filmpjes.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class DumpertFeedTest(unittest.TestCase):
    def test_feed_and_invalid_items(self):
        fixture = (ROOT / 'tests/fixtures/dumpert-rss.xml').read_text()
        with patch.object(module, 'get', return_value=fixture) as fetch:
            items = module.dumpert(datetime(2026, 12, 4, tzinfo=timezone.utc))
        self.assertIn('/mobile_api/json/rss', fetch.call_args.args[0])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['titel'], 'Een titel')
        self.assertEqual(items[0]['thumb'], 'https://img.dumpert.nl/test.jpg')
        self.assertNotIn('embed', items[0])

    def test_bad_xml_fails_closed(self):
        with patch.object(module, 'get', return_value='<html>'):
            with self.assertRaises(ValueError):
                module.dumpert(datetime(2026, 12, 4, tzinfo=timezone.utc))

    def test_no_item_page_scrape(self):
        script = (ROOT / 'scripts/fix-dumpert.mjs').read_text()
        self.assertNotIn('__DUMPERT_CONTEXT__', script)
        self.assertNotIn('fetch(', script)

if __name__ == '__main__':
    unittest.main()
