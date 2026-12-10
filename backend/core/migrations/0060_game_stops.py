from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0059_game_ledger')]

    operations = [
        migrations.AddField(model_name='gamemember', name='stops', field=models.JSONField(blank=True, default=list)),
    ]
