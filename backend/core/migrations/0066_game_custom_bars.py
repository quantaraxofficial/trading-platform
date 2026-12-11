from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0065_game_kinds')]
    operations = [migrations.AddField(model_name='tradinggame', name='custom_bars', field=models.JSONField(blank=True, null=True))]
